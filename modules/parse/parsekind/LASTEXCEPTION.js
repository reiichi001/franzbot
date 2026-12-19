const {
	escapeCodeBlock, escapeMarkdown,
} = require('discord.js');
const {
	collapsedText, collapsible, container, logTimestamp, textDisplay,
} = require('../components');

exports.execute = async (client, attachmentName, data) => {
	const debug = client.configdb.get('DEBUGMODE') ? ' - Debug Version' : '';
	const details = [
		'Info',
		'Context',
	]
		.filter(key => typeof data[key] === 'string' && data[key].trim())
		.map(key => collapsedText(key, `\`\`\`\n${escapeCodeBlock(data[key])}\n\`\`\``));

	return [
		container(
			13580863,
			textDisplay(`### ${escapeMarkdown(attachmentName)} LASTEXCEPTION parse results${debug}\n`
			+ `**Timestamp:** ${logTimestamp(data.When)}`),
			...details.length ? [collapsible(...details)] : [],
			textDisplay(`-# ${client.configdb.get('FRANZBOT_VERSION')}`)
		),
	];
};
