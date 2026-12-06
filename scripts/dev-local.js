import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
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

function readPort(name, fallback) {
  const port = Number(process.env[name] ?? fallback)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${name} phải là cổng từ 1 đến 65535.`)
  return port
}

function checkPort(port) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: 'localhost', port, timeout: 1_000 })
    socket.once('connect', () => {
      socket.destroy()
      reject(new Error(`Cổng ${port} đang được dùng. Dừng WebGIS hoặc tiến trình cũ ở cổng này rồi chạy lại npm run dev.`))
    })
    socket.once('error', () => resolve())
    socket.once('timeout', () => { socket.destroy(); resolve() })
  })
}

async function startPostgis() {
  if (process.platform === 'win32') {
    const probe = spawn('docker', ['info', '--format', '{{.ServerVersion}}'], { cwd: root, stdio: 'ignore', windowsHide: true })
    const ready = await new Promise((resolve) => {
      probe.once('error', () => resolve(false))
      probe.once('exit', (code) => resolve(code === 0))
    })
    if (!ready) {
      console.log('Đang mở Docker Desktop…')
      try {
        await run('docker', ['desktop', 'start', '--timeout', '45'])
      } catch (error) {
        throw new Error('Docker chưa sẵn sàng. Mở Docker Desktop, chờ Engine chạy rồi thử lại.', { cause: error })
      }
    }
  }
  try {
    await run('docker', ['compose', 'up', '-d', '--wait', 'postgres'])
  } catch (error) {
    throw new Error('Không khởi động được PostGIS. Kiểm tra Docker và cổng 5432.', { cause: error })
  }
}

async function waitForApi(port, signal) {
  const endpoint = `http://localhost:${port}/api/health/ready`
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline && !signal.aborted) {
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.any([signal, AbortSignal.timeout(1_500)]) })
      if (response.ok && (await response.json()).status === 'ready') return
    } catch {
      // The API may still be starting.
    }
    await delay(300, undefined, { signal })
  }
  throw new Error(`API và cơ sở dữ liệu chưa sẵn sàng tại ${endpoint}.`)
}

async function main() {
  if (!npm) throw new Error('Chạy npm run dev tại thư mục gốc.')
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

  const frontendPort = readPort('WEBGIS_DEV_FRONTEND_PORT', 5173)
  const apiPort = readPort('WEBGIS_DEV_API_PORT', 3001)
  if (frontendPort === apiPort) throw new Error('Frontend và API cần hai cổng khác nhau.')
  await Promise.all([checkPort(frontendPort), checkPort(apiPort)])
  const apiEnv = {
    ...process.env,
    NODE_ENV: 'development',
    PORT: String(apiPort),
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
    WEBGIS_DEV_API_PORT: String(apiPort),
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

  await startPostgis()
  await run(process.execPath, [npm, 'run', 'db:migrate'], apiEnv)
  await run(process.execPath, [npm, 'run', 'db:seed'], apiEnv)
  await run(process.execPath, [npm, '--prefix', 'backend', 'run', 'user:bootstrap', '--', `--user=${admin}`, '--name=Admin', '--role=admin', '--if-missing'], apiEnv)

  const api = start(process.execPath, ['--import', 'tsx', 'src/server.ts'], backend, apiEnv)
  let frontend
  const startup = new AbortController()
  const stop = () => {
    startup.abort()
    api.child.kill()
    frontend?.child.kill()
  }
  let interrupted = false
  const interrupt = () => {
    interrupted = true
    stop()
  }
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  try {
    await Promise.race([waitForApi(apiPort, startup.signal), api.done.then((code) => {
      throw new Error(`API dừng với mã ${code} trước khi sẵn sàng.`)
    })])
    frontend = start(process.execPath, [vite, '--open', '/login', '--port', String(frontendPort), '--strictPort'], root, frontendEnv)
    const code = await Promise.race([api.done, frontend.done])
    process.exitCode = interrupted ? 0 : code
  } catch (error) {
    if (!interrupted) throw error
  } finally {
    stop()
    await Promise.allSettled([api.done, frontend?.done])
    process.removeListener('SIGINT', interrupt)
    process.removeListener('SIGTERM', interrupt)
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
