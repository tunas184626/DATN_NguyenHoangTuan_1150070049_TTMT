import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseEnv, promisify } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const backend = fileURLToPath(new URL('../backend/', import.meta.url))
const vite = 'node_modules/vite/bin/vite.js'
const npm = process.env.npm_execpath
const execFileAsync = promisify(execFile)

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

async function dockerEngineReady() {
  try {
    const { stdout } = await execFileAsync('docker', ['version', '--format', '{{.Server.Version}}'], {
      cwd: root, timeout: 4_000, windowsHide: true,
    })
    return Boolean(stdout.trim())
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Chưa tìm thấy lệnh docker. Kiểm tra Docker Desktop đã cài và mở lại terminal.')
    return false
  }
}

async function startDockerDesktop() {
  if (await dockerEngineReady()) return

  console.log('Đang mở Docker Desktop và chờ Docker Engine, tối đa 3 phút…')
  try {
    await execFileAsync('docker', ['desktop', 'start', '--detach'], { cwd: root, timeout: 10_000, windowsHide: true })
  } catch {
    // An in-progress or timed-out launcher can leave Docker starting in the background.
    console.log('Đang kiểm tra Docker Engine. Nếu Docker Desktop hiện yêu cầu khởi tạo, hãy hoàn tất trong cửa sổ Docker.')
  }

  const deadline = Date.now() + 180_000
  let nextNotice = Date.now() + 15_000
  while (Date.now() < deadline) {
    if (await dockerEngineReady()) {
      console.log('Docker Engine đã sẵn sàng. Đang khởi động PostGIS…')
      return
    }
    if (Date.now() >= nextNotice) {
      console.log('Docker Engine vẫn đang khởi động…')
      nextNotice = Date.now() + 15_000
    }
    await delay(2_000)
  }
  throw new Error('Docker Engine chưa sẵn sàng sau 3 phút. Kiểm tra trạng thái hoặc lỗi khởi động trong Docker Desktop rồi chạy lại npm run dev.')
}

async function startPostgis() {
  if (process.platform === 'win32') await startDockerDesktop()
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
