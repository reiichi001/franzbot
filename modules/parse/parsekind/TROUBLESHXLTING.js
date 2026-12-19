const {
	escapeMarkdown,
} = require('discord.js');
const {
	container, fields, logTimestamp, textDisplay,
} = require('../components');

const PLATFORMS = [
	'Windows',
	'Wine on Linux',
	'XLCore on Linux',
	'macOS',
];
const INJECTION_METHODS = [
	'Entrypoint',
	'DLL Injection',
	'ACL Only',
];
const INDEX_STATES = [
	'Failed',
	'Exception',
	'NoGame',
	'ReferenceNotFound',
	'ReferenceFetchFailure',
	'Success',
];

function gameVersion(version) {
	return version === '2012.01.01.0000.0000' ? 'not installed' : version ?? 'error';
}

exports.execute = async (client, attachmentName, data) => {
	const debug = client.configdb.get('DEBUGMODE') ? ' - Debug Version' : '';
	const info = [
		[
			'XIVLauncher version',
			data.LauncherVersion ?? 'Unknown',
		],
		[
			'XL Git Hash',
			data.LauncherHash ?? 'Unknown',
		],
		[
			'Official XL Release',
			data.Official ? 'yes' : 'no',
		],
	];
	const platform = PLATFORMS[data.Platform];
	if (platform) {
		info.push([
			'Platform',
			platform,
		]);
	}
	info.push([
		'Log Timestamp',
		logTimestamp(data.When),
	]);

	const launcherSettings = [
		[
			'Autologin',
			data.IsAutoLogin ? 'enabled' : 'disabled',
		],
		[
			'DPI Aware',
			data.DpiAwareness ? 'no' : 'yes',
		],
		[
			'Encrypted Arguments',
			data.EncryptArguments ? 'enabled' : 'disabled',
		],
		[
			'UID Cache',
			data.IsUidCache ? 'enabled' : 'disabled',
		],
		[
			'Dalamud',
			data.DalamudEnabled ? 'enabled' : 'disabled',
		],
	];
	if (data.DalamudEnabled) {
		const method = INJECTION_METHODS[data.DalamudLoadMethod];
		if (method) {
			launcherSettings.push([
				'Injection Method',
				method,
			]);
		}
		launcherSettings.push([
			'Injection Delay',
			`${data.DalamudInjectionDelay || 0}ms`,
		]);
	}

	const gameInfo = [
		[
			'A Realm Reborn',
			gameVersion(data.ObservedGameVersion),
		],
		[
			'Heavensward',
			gameVersion(data.ObservedEx1Version),
		],
		[
			'Stormblood',
			gameVersion(data.ObservedEx2Version),
		],
		[
			'Shadowbringers',
			gameVersion(data.ObservedEx3Version),
		],
		[
			'Endwalker',
			gameVersion(data.ObservedEx4Version),
		],
		[
			'Dawntrail',
			gameVersion(data.ObservedEx5Version),
		],
		[
			'BCK files match',
			data.BckMatch ? 'yes' : 'no',
		],
	];
	const indexState = INDEX_STATES[data.IndexIntegrity];
	if (indexState) {
		gameInfo.push([
			'Index Integrity',
			indexState,
		]);
	}

	return [
		container(
			4886754,
			textDisplay(`### ${escapeMarkdown(attachmentName)} XLTROUBLESHOOTING parse results${debug}\n`
			+ `Franzbot has parsed your XIVLauncher log file.\n\n${fields(info)}`),
			textDisplay(`### General Launcher Settings\n${fields(launcherSettings)}`),
			textDisplay(`### Game Version Information\n${fields(gameInfo)}`),
			textDisplay(`-# ${client.configdb.get('FRANZBOT_VERSION')}`)
		),
	];
};
