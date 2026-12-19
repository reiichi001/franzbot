const {
	escapeMarkdown,
} = require('discord.js');
const {
	collapsedText, collapsible, container, fields, textDisplay,
} = require('../components');
const nagMessage = require('../customrepoplugin');

const OFFICIAL_SOURCES = new Set([
	null,
	'',
	'OFFICIAL',
	'https://kamori.goats.dev/Plugin/PluginMaster',
]);

function formatPlugins(plugins, data) {
	return plugins.map(plugin => {
		const nameAndVersion = `**${escapeMarkdown(String(plugin.Name))}** - ${escapeMarkdown(String(plugin.AssemblyVersion))}`;
		const name = plugin.Disabled ? `~~${nameAndVersion}~~` : nameAndVersion;
		if (!data.PluginStates || !Object.hasOwn(data.PluginStates, plugin.InternalName)) {
			return name;
		}

		const state = data.PluginStates[plugin.InternalName];
		if (state === 'Loaded') {
			return `✅ ${name} _(Loaded)_`;
		}
		if (data.EverStartedLoadingPlugins?.includes(plugin.InternalName)) {
			return `⚠️ ${name} _(${state}, but started loading)_`;
		}
		return `❌ ${name} _(${state})_`;
	}).join('\n');
}

// The guild id is used only to decide whether to show the custom-repo warning.
exports.execute = async (client, guildId, attachmentName, data) => {
	const plugins = [...data.LoadedPlugins ?? []]
		.sort((a, b) => String(a.Name).toLowerCase()
			.localeCompare(String(b.Name).toLowerCase()));
	const official = plugins.filter(plugin => OFFICIAL_SOURCES.has(plugin.InstalledFromUrl));
	const custom = plugins.filter(plugin => !OFFICIAL_SOURCES.has(plugin.InstalledFromUrl));
	const anyCustomRepoPluginsLoaded = custom.some(plugin => data.PluginStates
		&& Object.hasOwn(data.PluginStates, plugin.InternalName)
		&& (data.PluginStates[plugin.InternalName] === 'Loaded'
			|| data.EverStartedLoadingPlugins?.includes(plugin.InternalName)));

	const settings = [
		[
			'Dalamud Testing',
			data.BetaKey?.length > 1 ? data.BetaKey : 'null',
		],
		[
			'Plugin Testing',
			data.DoPluginTest ? 'Yes' : 'No',
		],
		[
			'Has custom repos',
			data.HasThirdRepo ? 'Yes' : 'No',
		],
		[
			'Loading all API levels',
			data.LoadAllApiLevels ? 'Yes' : 'No',
		],
		[
			'ForcedMinHook',
			data.ForcedMinHook ? 'Yes' : 'No',
		],
		[
			'InterfaceLoaded',
			data.InterfaceLoaded ? 'Yes' : 'No',
		],
	];
	if (data.EverStartedLoadingPlugins) {
		settings.push([
			'Custom repo plugins enabled',
			anyCustomRepoPluginsLoaded ? 'Yes' : 'No',
		]);
	}

	const lists = [];
	if (official.length) {
		lists.push(collapsedText(`Official plugins (${official.length})`, formatPlugins(official, data)));
	}
	if (custom.length) {
		lists.push(collapsedText(`Custom repo / unsupported plugins (${custom.length})`, formatPlugins(custom, data)));
	}
	// TODO: Remove the client update notice when stable discord.js ships Collapsible builders.
	const notice = lists.length
		? "\n\nIf you can't see the collapsible text fields for the plugin lists, please update your discord app."
		: '';
	const debug = client.configdb.get('DEBUGMODE') ? ' - Debug Version' : '';
	const cards = [
		container(
			13580863,
			textDisplay(`### ${escapeMarkdown(attachmentName)} TROUBLESHOOTING parse results${debug}\n`
			+ `Franzbot has parsed your Dalamud log file.${notice}`),
			textDisplay(fields(settings)),
			lists.length ? collapsible(...lists) : textDisplay('No plugins installed according to troubleshooting blob.'),
			textDisplay(`-# DalamudVersion: ${data.DalamudVersion}\n`
				+ `-# DalamudGitHash: ${data.DalamudGitHash}\n`
				+ `-# GameVersion: ${data.GameVersion}`)
		),
	];

	if (guildId && anyCustomRepoPluginsLoaded && [
		client.configdb.get('GUILDID_GOAT'),
		client.configdb.get('GUILDID_XIVONMAC'),
		client.configdb.get('GUILDID_TESTING'),
	].includes(guildId)) {
		cards.push(nagMessage.replyComponent(client));
	}
	return cards;
};
