import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const backend = fileURLToPath(new URL('../backend/', import.meta.url))
const vite = 'node_modules/vite/bin/vite.js'
const npm = process.env.npm_execpath

function start(command, args, cwd = root, env = process.env) {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit', windowsHide: true })
  const done = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code) => resolve(code ?? 1))
  })
  return { child, done }
}

async function run(command, args, env) {
  const { done } = start(command, args, root, env)
  const code = await done
  const name = command === process.execPath ? 'npm' : command
  if (code !== 0) throw new Error(`${name} dừng với mã ${code}.`)
}

async function readEnv(path, optional = false) {
  try {
    return parseEnv(await readFile(new URL(path, import.meta.url), 'utf8'))
  } catch (error) {
    if (optional && error.code === 'ENOENT') return {}
    throw error
  }
}

async function main() {
  if (!npm) throw new Error('Chạy npm run dev:local tại thư mục gốc.')
  const [auth, database, currentBackend] = await Promise.all([
    readEnv('../.env.example'),
    readEnv('../backend/.env.example'),
    readEnv('../backend/.env', true),
  ])
  const project = URL.parse(auth.VITE_SUPABASE_URL ?? '')
  const admin = auth.WEBGIS_LOCAL_ADMIN_UID
  const databaseUrl = URL.parse(database.DATABASE_URL ?? '')
  if (project?.protocol !== 'https:' || project.hostname === 'your-project.supabase.co' ||
    !auth.VITE_SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_') || !admin) {
    throw new Error('Thiếu cấu hình Supabase hoặc UID quản trị local trong .env.example.')
  }
  if (databaseUrl?.hostname !== 'localhost' && databaseUrl?.hostname !== '127.0.0.1') {
    throw new Error('dev:local cần DATABASE_URL của PostGIS local trong backend/.env.example.')
  }

  const frontendPort = process.env.WEBGIS_DEV_FRONTEND_PORT ?? '5173'
  const apiPort = process.env.WEBGIS_DEV_API_PORT ?? '3001'
  const apiEnv = {
    ...process.env,
    NODE_ENV: 'development',
    PORT: apiPort,
    CORS_ORIGINS: `http://localhost:${frontendPort}`,
    DATABASE_URL: database.DATABASE_URL,
    DATABASE_SSL: 'false',
    AUTH_MODE: 'supabase',
    SUPABASE_URL: project.origin,
    SUPABASE_JWT_AUDIENCE: 'authenticated',
    SUPABASE_SECRET_KEY: currentBackend.SUPABASE_URL === project.origin ? currentBackend.SUPABASE_SECRET_KEY ?? '' : '',
  }
  const frontendEnv = {
    ...process.env,
    NODE_ENV: 'development',
    VITE_API_URL: '/api',
    VITE_SUPABASE_URL: project.origin,
    VITE_SUPABASE_PUBLISHABLE_KEY: auth.VITE_SUPABASE_PUBLISHABLE_KEY,
  }

  if (!existsSync(new URL(`../${vite}`, import.meta.url))) await run(process.execPath, [npm, 'ci', '--include=dev'])
  if (!existsSync(new URL('../backend/node_modules/tsx/package.json', import.meta.url))) {
    await run(process.execPath, [npm, '--prefix', 'backend', 'ci', '--include=dev'])
  }
  const data = 'public/data/cad-vector/operational-map-wgs84.geojson'
  if ((await stat(new URL(`../${data}`, import.meta.url))).size < 512) {
    await run('git', ['lfs', 'pull', `--include=${data}`, '--exclude='])
  }

  try {
    await run('docker', ['compose', 'up', '-d', '--wait', 'postgres'])
  } catch (error) {
    throw new Error('Không khởi động được PostGIS. Kiểm tra Docker Desktop và cổng 5432 rồi chạy lại.', { cause: error })
  }
  await run(process.execPath, [npm, 'run', 'db:migrate'], apiEnv)
  await run(process.execPath, [npm, 'run', 'db:seed'], apiEnv)
  await run(process.execPath, [npm, '--prefix', 'backend', 'run', 'user:bootstrap', '--', `--user=${admin}`, '--name=Admin', '--role=admin', '--if-missing'], apiEnv)

  const api = start(process.execPath, ['--import', 'tsx', 'src/server.ts'], backend, apiEnv)
  const frontend = start(process.execPath, [vite, '--open', '/login', '--port', frontendPort, '--strictPort'], root, frontendEnv)
  const stop = () => {
    api.child.kill()
    frontend.child.kill()
  }
  let interrupted = false
  const interrupt = () => {
    interrupted = true
    stop()
  }
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  try {
    const code = await Promise.race([api.done, frontend.done])
    process.exitCode = interrupted ? 0 : code
  } finally {
    stop()
    await Promise.allSettled([api.done, frontend.done])
    process.removeListener('SIGINT', interrupt)
    process.removeListener('SIGTERM', interrupt)
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
