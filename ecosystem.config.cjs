// RBM default atomic layout. Keep PM2's consumer paths on current, not on the
// physical candidate. Node resolves its entry module to the running release.
const path = require('node:path');
const fs = require('node:fs');
const {parseEnv} = require('node:util');
const release = fs.realpathSync(__dirname);
if (path.basename(path.dirname(release)) !== 'releases' || !/^rbm-/.test(path.basename(release))) {
  throw new Error('ASTAGS PM2 configuration requires the RBM releases/<id> layout.');
}
const project = path.dirname(path.dirname(release));
const current = path.join(project, 'current');
if (fs.realpathSync(current) !== release) throw new Error('PM2 must activate the selected current release.');
const config = path.join(project, 'shared', 'astags.env');
const {PORT} = parseEnv(fs.readFileSync(config, 'utf8'));
if (!/^[0-9]+$/.test(PORT || '') || Number(PORT) < 1 || Number(PORT) > 65535) throw new Error('Invalid ASTAGS production PORT.');
module.exports = {
  apps: [{
    name: 'astags',
    cwd: current,
    script: './scripts/serve-hosted.mjs',
    args: ['--config', config, '--rbm'],
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    kill_timeout: 30000,
    restart_delay: 1000,
    env: { NODE_ENV: 'production', PORT }
  }]
};
