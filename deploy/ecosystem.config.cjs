// pm2 start deploy/ecosystem.config.cjs   (run from the project folder, after `npm run build`)
// Two copies of the website, two of the API, one background worker. For one copy of each, delete the second ones and leave RUN_WORKER out.
// Needs in server/.env: REDIS_URL (shared cache and limits), S3 settings (or one shared UPLOAD_DIR) and the same JWT_SECRET / ID_ENCRYPTION_KEY everywhere.
const path = require('path')
const root = path.join(__dirname, '..'), server = path.join(root, 'server')
const web = port => ({ name: `web-${port}`, cwd: root, script: 'node_modules/next/dist/bin/next', args: `start -H 127.0.0.1 -p ${port}`, env: { NODE_ENV: 'production', BACKEND_URL: 'http://127.0.0.1:5000' } })
const api = port => ({ name: `api-${port}`, cwd: server, script: 'src/server.js', node_args: '--env-file-if-exists=.env', kill_timeout: 12000, env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: port, RUN_WORKER: 'false' } })
module.exports = {
  apps: [
    web(3000), web(3002), api(5050), api(5051),
    { name: 'worker', cwd: server, script: 'src/worker.js', node_args: '--env-file-if-exists=.env', kill_timeout: 12000, env: { NODE_ENV: 'production' } },
  ],
}
