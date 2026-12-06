import { readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { parseEnv } from 'node:util'

const root = new URL('../', import.meta.url)
const frontendEnv = new URL('.env', root)
const backendEnv = new URL('backend/.env', root)

async function readEnvFile(file, fallback) {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return fallback
  }
}

function updateEnv(contents, settings) {
  const newline = contents.includes('\r\n') ? '\r\n' : '\n'
  for (const [name, value] of Object.entries(settings)) {
    const assignment = `${name}=${value}`
    const pattern = new RegExp(`^[\\t ]*(?:export[\\t ]+)?${name}[\\t ]*=.*$`, 'gm')
    contents = pattern.test(contents)
      ? contents.replace(pattern, assignment)
      : `${contents}${contents && !contents.endsWith('\n') ? newline : ''}${assignment}${newline}`
  }
  return contents
}

function hasConflictingEnv(settings, overrides) {
  return Object.entries(settings).some(([name, value]) => Object.hasOwn(overrides, name) && overrides[name] !== value)
}

async function setupAuth() {
  const input = createInterface({ input: stdin, output: stdout })
  let projectUrl
  let publishableKey
  try {
    const urlInput = await input.question('Project URL: ')
    const url = URL.parse(urlInput.trim().replace(/^(?:VITE_)?SUPABASE_URL\s*=\s*/, ''))
    if (!url || url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash ||
      url.username || url.password || url.hostname === 'your-project.supabase.co') {
      throw new Error('Hãy copy Project URL (dòng SUPABASE_URL) từ Supabase Connect.')
    }
    projectUrl = url.origin

    const keyInput = await input.question('Publishable key: ')
    publishableKey = keyInput.trim().replace(/^(?:VITE_)?SUPABASE_PUBLISHABLE_KEY\s*=\s*/, '')
    if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey) || publishableKey === 'sb_publishable_your_key') {
      throw new Error('Hãy copy đủ dòng SUPABASE_PUBLISHABLE_KEY. Publishable key bắt đầu bằng sb_publishable_.')
    }
  } finally {
    input.close()
  }

  const frontendSettings = { VITE_SUPABASE_URL: projectUrl, VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey }
  const backendSettings = { AUTH_MODE: 'supabase', SUPABASE_URL: projectUrl }
  const overrideFiles = ['.env.local', '.env.development', '.env.development.local']
  const overrides = await Promise.all(overrideFiles.map(async (name) => parseEnv(await readEnvFile(new URL(name, root), ''))))
  if (hasConflictingEnv(frontendSettings, Object.assign({}, ...overrides, process.env))) {
    throw new Error('Vite ưu tiên cấu hình khác. Kiểm tra các biến VITE_SUPABASE_* trong terminal, .env.local, .env.development hoặc .env.development.local rồi chạy lại.')
  }
  if (hasConflictingEnv(backendSettings, process.env)) {
    throw new Error('AUTH_MODE hoặc SUPABASE_URL trong terminal đang ghi đè backend/.env. Hãy kiểm tra biến môi trường rồi chạy lại.')
  }

  const [frontend, existingBackend] = await Promise.all([
    readEnvFile(frontendEnv, ''),
    readEnvFile(backendEnv, null),
  ])
  const backend = existingBackend ?? await readFile(new URL('backend/.env.example', root), 'utf8')
  await writeFile(frontendEnv, updateEnv(frontend, frontendSettings), 'utf8')
  await writeFile(backendEnv, updateEnv(backend, backendSettings), 'utf8')

  console.log('Đã lưu cấu hình Supabase. Chạy lại npm run dev:frontend và npm run dev:backend để dùng cấu hình riêng.')
  console.log('Mở http://localhost:5173/login để đăng nhập bằng tài khoản của project.')
}

setupAuth().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
