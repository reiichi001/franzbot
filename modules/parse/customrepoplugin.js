const {
	ComponentType, EmbedBuilder, resolveColor,
} = require('discord.js');
const {
	container, textDisplay,
} = require('./components');

const title = 'Please disable plugins from custom repositories';
const description = 'Support for plugins from external sources is not provided here. '
	+ 'In order for us to help you, please disable or remove any plugins that have come from a '
	+ 'custom plugin repository that you added in Dalamud Settings.\n\n'
	+ 'Unsupported plugins will have a yellow 3 on their icon in the plugin installer. '
	+ 'If your game is crashing before you can uninstall them, '
	+ 'you can also remove plugins manually - see `/faq deleteplugin`.';
const thumbnail = 'https://cdn.discordapp.com/attachments/687530726756712478/968717497610149908/unknown.png';

exports.replyComponent = client => container(
	resolveColor(client.configdb.get('EMBED_NORMAL_COLOR')),
	{
		type: ComponentType.Section,
		components: [textDisplay(`### ${title}\n${description}`)],
		accessory: {
			type: ComponentType.Thumbnail,
			media: {
				url: thumbnail,
			},
		},
	},
	textDisplay(`-# ${client.configdb.get('FRANZBOT_VERSION')}`)
);

// FAQ entries still use embeds; only the parser uses the component version.
exports.replyMessage = (client, faqName) => new EmbedBuilder()
	.setTitle(title)
	.setDescription(description)
	.setColor(client.configdb.get('EMBED_NORMAL_COLOR'))
	.setThumbnail(thumbnail)
	.setFooter({
		text: faqName
			? `\`/faq ${faqName}\` · ${client.configdb.get('FRANZBOT_VERSION')}`
			: client.configdb.get('FRANZBOT_VERSION'),
	});
