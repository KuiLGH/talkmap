const { join, resolve, dirname, isAbsolute } = require('node:path');

// Keep development checkouts and portable installations independent.
function dataDirectory({ root, executable, override = process.env.TALKMAP_DESKTOP_DATA }) {
  if (override) {
    if (!isAbsolute(override)) throw Error('TALKMAP_DESKTOP_DATA 需要使用绝对路径');
    return resolve(override);
  }
  return executable ? join(dirname(executable), 'TalkMapData') : join(root, '.local', 'TalkMapData');
}
module.exports = { dataDirectory };
