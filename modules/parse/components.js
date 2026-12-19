const {
	ComponentType, MessageFlags,
} = require('discord.js');
const {
	extname,
} = require('node:path');

const MAX_TEXT_LENGTH = 4000;
const MAX_COMPONENTS = 40;
// Leave space for the part number in a multi-message result.
const PART_TEXT_RESERVE = 80;
const CHUNK_LENGTH = 3500;

function textDisplay(content) {
	return {
		type: ComponentType.TextDisplay,
		content,
	};
}

function container(accentColor, ...components) {
	return {
		type: ComponentType.Container,
		// eslint-disable-next-line camelcase -- Discord API field name.
		accent_color: accentColor,
		components,
	};
}

function collapsible(...items) {
	// TODO: Replace this raw payload with CollapsibleBuilder and
	// CollapsibleItemBuilder once they are available in stable discord.js.
	return {
		type: ComponentType.Collapsible ?? 24,
		items,
	};
}

function collapsedText(label, content, expanded = false) {
	return {
		label,
		expanded,
		components: [textDisplay(content)],
	};
}

// A DM and its relay can use the same parsed cards. Only expand the outgoing copy.
function expandCollapsibleItems(component) {
	if (component.type === (ComponentType.Collapsible ?? 24)) {
		return {
			...component,
			items: component.items.map(item => ({
				...item,
				expanded: true,
			})),
		};
	}
	if (component.components) {
		return {
			...component,
			components: component.components.map(expandCollapsibleItems),
		};
	}
	return component;
}

function fields(entries) {
	return entries.map(([
		label,
		value,
	]) => `**${label}:** ${value}`).join('\n');
}

function logTimestamp(when) {
	const timestamp = Math.round(Date.parse(when) / 1000);
	return Number.isFinite(timestamp) ? `${when} · <t:${timestamp}:F>` : when || 'Unknown';
}

function fileDisplay(name) {
	return {
		type: ComponentType.File,
		file: {
			url: `attachment://${name}`,
		},
	};
}

function flatten(components) {
	return components.flatMap(component => [
		component,
		...flatten(component.components ?? []),
		...flatten(component.items?.flatMap(item => item.components) ?? []),
		...component.accessory ? [component.accessory] : [],
	]);
}

function fits(components, reservePartNumber = false) {
	const all = flatten(components);
	const componentLimit = MAX_COMPONENTS - (reservePartNumber ? 1 : 0);
	const textLimit = MAX_TEXT_LENGTH - (reservePartNumber ? PART_TEXT_RESERVE : 0);
	return all.length <= componentLimit
		&& all.reduce((length, component) => length + (component.content?.length ?? 0), 0) <= textLimit;
}

// Prefer line breaks so plugin rows and stack frames stay together. A single
// very long line is split without separating a Unicode surrogate pair.
function splitText(content) {
	if (content.length <= CHUNK_LENGTH) {
		return [content];
	}
	const fence = '```\n';
	const close = '\n```';
	const fenced = content.startsWith(fence) && content.endsWith(close);
	const body = fenced ? content.slice(fence.length, -close.length) : content;
	const limit = CHUNK_LENGTH - (fenced ? fence.length + close.length : 0);
	const chunks = [];
	for (let start = 0; start < body.length;) {
		let end = Math.min(start + limit, body.length);
		if (end < body.length) {
			const lineEnd = body.slice(start, end).lastIndexOf('\n');
			if (lineEnd >= 0) {
				end = start + lineEnd + 1;
			}
			else if (body.charCodeAt(end) >= 0xDC00 && body.charCodeAt(end) <= 0xDFFF) {
				end--;
			}
		}
		const chunk = body.slice(start, end);
		chunks.push(fenced ? `${fence}${chunk}${close}` : chunk);
		start = end;
	}
	return chunks;
}

function splitChild(component) {
	if (component.type === ComponentType.TextDisplay) {
		return splitText(component.content).map(textDisplay);
	}
	if (component.items) {
		// The log parsers use one Text Display per collapsible item.
		return component.items.flatMap(item => {
			const chunks = splitText(item.components[0].content);
			return chunks.map((chunk, index) => collapsible(collapsedText(
				chunks.length === 1 ? item.label : `${item.label} (${index + 1}/${chunks.length})`,
				chunk,
				item.expanded
			)));
		});
	}
	return [component];
}

function splitCard(card, fitsPage) {
	if (fitsPage([card])) {
		return [card];
	}
	if (card.type !== ComponentType.Container) {
		return splitChild(card);
	}

	const heading = card.components[0].content?.split('\n')[0]?.slice(0, 250) ?? '### Parse results';
	const parts = card.components.flatMap(splitChild);
	const cards = [];
	let children = [];
	const wrap = items => ({
		...card,
		components: items,
	});
	for (const part of parts) {
		if (children.length && !fitsPage([
			wrap([
				...children,
				part,
			]),
		])) {
			cards.push(wrap(children));
			children = [textDisplay(`${heading} (continued)`)];
		}
		children.push(part);
	}
	cards.push(wrap(children));
	return cards;
}

function uniqueName(preferred, used) {
	let name = preferred;
	for (let n = 2; used.has(name); n++) {
		name = `log-${n}${extname(preferred)}`;
	}
	used.add(name);
	return name;
}

// Leave ordinary replies alone. Oversized results get numbered continuations;
// the user's original files are attached and displayed in the first message.
function buildLogMessages({
	content, components, files = [], notifyUsers = [], expandCollapsibles = false,
}) {
	const allowedMentions = {
		parse: [],
		users: notifyUsers,
		repliedUser: false,
	};
	if (!components?.length) {
		return [
			{
				content,
				files,
				allowedMentions,
			},
		];
	}

	const usedNames = new Set();
	// File components reference attachment names, so two identical names need
	// distinct upload names even when the original attachments have unique IDs.
	const uploads = files.map(file => ({
		...file,
		name: uniqueName(file.name, usedNames),
	}));
	const cards = expandCollapsibles ? components.map(expandCollapsibleItems) : components;
	const intro = content ? [textDisplay(content)] : [];
	const sources = uploads.map(file => fileDisplay(file.name));
	const message = {
		flags: MessageFlags.IsComponentsV2,
		allowedMentions,
		components: [
			...intro,
			...cards,
			...sources,
		],
		files: uploads,
	};
	if (fits(message.components)) {
		return [message];
	}

	const fitsPage = parts => fits(parts, true);
	const pages = [];
	let parts = [...sources];
	for (const card of [
		...intro,
		...cards,
	]) {
		for (const part of splitCard(card, fitsPage)) {
			if (parts.length && !fitsPage([
				...parts,
				part,
			])) {
				pages.push(parts);
				parts = [];
			}
			parts.push(part);
		}
	}
	pages.push(parts);
	return pages.map((page, index) => ({
		flags: message.flags,
		components: [
			textDisplay(`-# Log parse results · Part ${index + 1} of ${pages.length}`),
			...index === 0
				? [
					...page.slice(sources.length),
					...sources,
				]
				: page,
		],
		files: index === 0 ? uploads : [],
		allowedMentions: index === 0
			? allowedMentions
			: {
				parse: [],
				repliedUser: false,
			},
	}));
}

module.exports = {
	buildLogMessages,
	collapsedText,
	collapsible,
	container,
	fields,
	logTimestamp,
	textDisplay,
};
