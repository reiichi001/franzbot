const assert = require('node:assert/strict');
const {
	test,
} = require('node:test');
const {
	Client, ComponentType, MessageFlags, MessagePayload,
} = require('discord.js');
const {
	parseLog,
} = require('../modules/parseLog');
const {
	buildLogMessages,
} = require('../modules/parse/components');
const {
	postParsedResults, sendLogMessage, sendLogReply,
} = require('../modules/respond');
const parseException = require('../modules/parse/parsekind/LASTEXCEPTION');
const parseDalamud = require('../modules/parse/parsekind/TROUBLESHOOTING');

const client = new Client({
	intents: [],
});
client.configdb = new Map([
	[
		'DEBUGMODE',
		true,
	],
	[
		'EMBED_NORMAL_COLOR',
		0x123456,
	],
	[
		'FRANZBOT_VERSION',
		'test-version',
	],
	[
		'GUILDID_TESTING',
		'test-guild',
	],
]);
const filename = 'dalamud.log';
const when = '2025-08-21T10:30:00Z';
const collapsibleType = ComponentType.Collapsible ?? 24;

function flatten(components) {
	return components.flatMap(component => [
		component,
		...flatten(component.components ?? []),
		...flatten(component.items?.flatMap(item => item.components) ?? []),
		...component.accessory ? [component.accessory] : [],
	]);
}

function collapsibleItems(components) {
	return flatten(components).flatMap(component => component.items ?? []);
}

function assertWithinLimits(payload) {
	const all = flatten(payload.components);
	assert.ok(all.length <= 40);
	assert.ok(all.reduce((sum, component) => sum + (component.content?.length ?? 0), 0) <= 4000);
	assert.ok(payload.files.length <= 10);
}

function exceptions(info, context) {
	return parseException.execute(client, filename, {
		When: when,
		Info: info,
		Context: context,
	});
}

test('a combined log sends all three parse kinds in one V2 reply', async () => {
	const log = Object.entries({
		TROUBLESHOOTING: {
			LoadedPlugins: [],
		},
		TROUBLESHXLTING: {
			When: when,
			Platform: 3,
			ObservedEx4Version: '2012.01.01.0000.0000',
			ObservedEx5Version: '7.0',
			DalamudEnabled: true,
			DalamudLoadMethod: 2,
			IndexIntegrity: 5,
		},
		LASTEXCEPTION: {
			When: when,
			Info: 'first line\r\nsecond line',
			Context: 'test context',
		},
	}).map(([
		key,
		data,
	]) => `${key}:${Buffer.from(JSON.stringify(data)).toString('base64')}`)
		.join('\n');
	const components = await parseLog(client, {
		name: filename,
		attachment: `data:text/plain,${encodeURIComponent(log)}`,
	});
	const posted = [];
	await postParsedResults({
		editReply: payload => posted.push(payload),
	}, components);
	assert.equal(posted.length, 1);
	assert.equal(components.length, 3);
	const {
		body,
	} = MessagePayload.create({
		client,
	}, posted[0]).resolveBody();
	assert.equal(body.flags, MessageFlags.IsComponentsV2);
	assert.equal(typeof body.content, 'undefined');
	assert.equal(typeof body.embeds, 'undefined');
	assert.deepEqual(body.allowed_mentions.parse, []);
	const all = flatten(body.components);
	const text = all.map(component => component.content ?? '').join('\n');
	assert.match(text, /No plugins installed/u);
	assert.doesNotMatch(text, /please update your discord app/u);
	assert.match(text, /Dawntrail:\*\* 7\.0/u);
	assert.match(text, /Index Integrity:\*\* Success/u);
	assert.match(text, /first line\r\nsecond line/u);
	assert.deepEqual(all.find(component => component.type === collapsibleType).items.map(item => [
		item.label,
		item.expanded,
	]), [
		[
			'Info',
			false,
		],
		[
			'Context',
			false,
		],
	]);
	assertWithinLimits(posted[0]);
});

test('plugin lists are grouped, sorted, collapsed, and preserve their states', async () => {
	const data = {
		DalamudVersion: '14.0.0',
		DalamudGitHash: 'abc123',
		GameVersion: '7.0',
		LoadedPlugins: [
			{
				Name: 'Zebra',
				InternalName: 'Zebra',
				InstalledFromUrl: '',
				AssemblyVersion: '1',
			},
			{
				Name: 'alpha',
				InternalName: 'alpha',
				InstalledFromUrl: 'OFFICIAL',
				AssemblyVersion: '2',
				Disabled: true,
			},
			{
				Name: 'Custom',
				InternalName: 'Custom',
				InstalledFromUrl: 'https://example.org',
				AssemblyVersion: '3',
			},
		],
		PluginStates: {
			Zebra: 'Loaded',
			alpha: 'Unloaded',
			Custom: 'Failed',
		},
		EverStartedLoadingPlugins: ['Custom'],
	};
	const [
		report,
		warning,
	] = await parseDalamud.execute(client, 'test-guild', filename, data);
	const {
		items,
	} = report.components.find(component => component.type === collapsibleType);
	assert.deepEqual(items.map(item => item.label), [
		'Official plugins (2)',
		'Custom repo / unsupported plugins (1)',
	]);
	assert.ok(items.every(item => item.expanded === false));
	assert.match(items[0].components[0].content, /❌ ~~\*\*alpha.*\n✅ \*\*Zebra/u);
	assert.match(items[1].components[0].content, /⚠️ .*Failed, but started loading/u);
	assert.ok(report.components[0].content.endsWith(
		"\n\nIf you can't see the collapsible text fields for the plugin lists, please update your discord app."
	));
	assert.equal(report.components.at(-1).content, '-# DalamudVersion: 14.0.0\n-# DalamudGitHash: abc123\n-# GameVersion: 7.0');
	assert.match(warning.components[0].components[0].content, /Please disable plugins/u);
	assert.equal((await parseDalamud.execute(client, 'other-guild', filename, data)).length, 1);

	// Both DM message replies and modal replies reuse the same cards as the relay.
	const dm = [];
	const relay = [];
	const components = [
		report,
		...await exceptions('Example exception', 'Example context'),
	];
	await postParsedResults({
		guildId: null,
		reply: payload => dm.push(payload),
	}, components);
	await postParsedResults({
		guildId: null,
		ephemeral: false,
		editReply: payload => dm.push(payload),
	}, components);
	await sendLogMessage(payload => relay.push(payload), {
		components,
	});
	assert.equal(dm.length, 2);
	assert.equal(relay.length, 1);
	for (const payload of dm) {
		assert.deepEqual(collapsibleItems(payload.components).map(item => item.expanded), [
			true,
			true,
			true,
			true,
		]);
	}
	assert.deepEqual(collapsibleItems(relay[0].components).map(item => item.expanded), [
		false,
		false,
		false,
		false,
	]);
});

test('long plugin lists keep every row in order across collapsed continuations', async () => {
	const components = await parseDalamud.execute(client, null, filename, {
		LoadedPlugins: Array.from({
			length: 180,
		}, (_, index) => ({
			Name: `Sample plugin ${String(index).padStart(3, '0')}`,
			AssemblyVersion: '1.0.0',
			InstalledFromUrl: 'OFFICIAL',
		})),
	});
	const getItems = cards => flatten(cards).flatMap(component => component.items ?? []);
	const [original] = getItems(components);
	const pages = buildLogMessages({
		components,
	});
	assert.ok(pages.length > 1);
	const chunks = pages.flatMap(page => {
		assertWithinLimits(page);
		return getItems(page.components);
	});
	assert.ok(chunks.every(item => !item.expanded));
	assert.ok(chunks.slice(0, -1).every(item => item.components[0].content.endsWith('\n')));
	assert.equal(chunks.map(item => item.components[0].content).join(''), original.components[0].content);
});

test('long exceptions continue in collapsed code blocks without losing any text', async () => {
	const info = `Start\r\n${'🌟'.repeat(2500)}\r\nEnd`;
	const components = await exceptions(info, 'Short context');
	const pages = buildLogMessages({
		components,
	});
	assert.ok(pages.length > 1);
	const items = pages.flatMap((page, index) => {
		assertWithinLimits(page);
		assert.equal(page.files.length, 0);
		assert.match(page.components[0].content, new RegExp(`Part ${index + 1} of ${pages.length}$`, 'u'));
		return flatten(page.components).flatMap(component => component.items ?? []);
	});
	const infoItems = items.filter(item => item.label.startsWith('Info ('));
	assert.ok(infoItems.length > 1);
	const text = infoItems.map(item => {
		assert.equal(item.expanded, false);
		const chunk = item.components[0].content;
		assert.match(chunk, /^```\n[\s\S]*\n```$/u);
		assert.ok(chunk.isWellFormed());
		return chunk.slice(4, -4);
	}).join('');
	assert.equal(text, info);
	assert.match(items.find(item => item.label === 'Context').components[0].content, /Short context/u);
});

test('the component count limit splits a batch without dropping any cards', async () => {
	const card = await exceptions('Sample exception', '');
	const components = Array.from({
		length: 12,
	}, () => card).flat();
	const pages = buildLogMessages({
		components,
	});
	assert.ok(pages.length > 1);
	const cards = pages.flatMap(page => {
		assertWithinLimits(page);
		assert.equal(page.files.length, 0);
		return page.components.filter(component => component.type === ComponentType.Container);
	});
	assert.deepEqual(cards, components);
});

test('private overflow uses ephemeral follow-ups and only re-uploads original files once', async () => {
	const components = await exceptions('a'.repeat(8400), '');
	const files = Array.from({
		length: 10,
	}, () => ({
		name: filename,
		attachment: Buffer.from('log'),
	}));
	const first = [];
	const followUps = [];
	const original = {
		url: 'https://example.org/message',
	};
	const result = await sendLogReply({
		ephemeral: true,
		editReply: payload => {
			first.push(payload);
			return original;
		},
		followUp: payload => followUps.push(payload),
	}, {
		components,
		files,
	});
	assert.equal(result, original);
	assert.equal(first.length, 1);
	assert.equal(new Set(first[0].files.map(file => file.name)).size, 10);
	assert.ok(followUps.length > 1);
	for (const payload of [
		...first,
		...followUps,
	]) {
		const items = collapsibleItems(payload.components);
		assert.ok(items.length > 0);
		assert.ok(items.every(item => item.expanded === true));
	}
	for (const payload of followUps) {
		assertWithinLimits(payload);
		assert.equal(payload.flags, MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral);
		assert.equal(payload.files.length, 0);
		assert.ok(!payload.components.some(component => component.type === ComponentType.File));
	}
});

test('public continuation after a receipt does not edit it or become private', async () => {
	const components = await exceptions('a'.repeat(4200), '');
	const posted = [];
	await sendLogReply({
		ephemeral: false,
		editReply: () => assert.fail('Expected follow-up after the original receipt'),
		followUp: payload => posted.push(payload),
	}, {
		components,
	}, {
		followUp: true,
	});
	assert.ok(posted.length > 1);
	assert.ok(posted.every(payload => payload.flags === MessageFlags.IsComponentsV2));
	const items = posted.flatMap(payload => collapsibleItems(payload.components));
	assert.ok(items.length > 0);
	assert.ok(items.every(item => item.expanded === false));
});

test('a Discord follow-up limit leaves delivered parts in place and marks the result incomplete', async () => {
	const components = await exceptions('a'.repeat(25000), '');
	const edits = [];
	let followUps = 0;
	await sendLogReply({
		ephemeral: true,
		editReply: payload => edits.push(payload),
		followUp: () => {
			if (++followUps === 6) {
				throw Object.assign(new Error('Follow-up limit reached'), {
					code: 40094,
				});
			}
		},
	}, {
		components,
	});
	assert.equal(followUps, 6);
	assert.equal(edits.length, 2);
	assert.match(edits[1].components[0].content, /Incomplete: Discord limited/u);
	assert.deepEqual(edits[1].components.slice(1), edits[0].components.slice(1));
	assert.ok(!Object.hasOwn(edits[1], 'files'));
});

test('an upload with no parsed results can still send a plain receipt and its file', () => {
	const files = [
		{
			name: filename,
			attachment: Buffer.from('log'),
		},
	];
	const [payload] = buildLogMessages({
		components: [],
		content: 'No parseable data',
		files,
	});
	assert.ok(!Object.hasOwn(payload, 'flags'));
	assert.equal(payload.content, 'No parseable data');
	assert.strictEqual(payload.files, files);
});
