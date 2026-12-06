import { z } from 'zod'
import { env } from '../config/env.js'
import type { AppRole } from '../middleware/authorization.js'
import { closePool, getPool } from './pool.js'

const argument = (name: string) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3)
const grantSchema = z.object({
  name: z.string({ error: 'Thêm --name với tên hiển thị.' }).trim().min(1, 'Tên hiển thị đang trống.').max(255, 'Tên hiển thị tối đa 255 ký tự.'),
  role: z.enum(['admin', 'manager', 'technician'], { error: 'Chọn --role=admin, --role=manager hoặc --role=technician.' }),
})

async function bootstrap(): Promise<void> {
  const user = z.uuid('Dán User UID từ Supabase Authentication → Users vào --user. UID phải có dạng UUID.').parse(argument('user')?.trim())
  const checkOnly = process.argv.includes('--check')
  const insertOnly = process.argv.includes('--if-missing')
  const grant = checkOnly ? null : grantSchema.parse({ name: argument('name'), role: argument('role') })
  if (!env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL trong backend/.env.')
  const target = URL.parse(env.DATABASE_URL)
  if (target?.hostname) console.log(`PostgreSQL: ${target.host}${target.pathname}`)

  if (!grant) {
    const { rows: [account] } = await getPool().query<{ role: AppRole; active: boolean }>(
      'select role, active from app_users where auth_user_id=$1',
      [user],
    )
    if (!account) throw new Error(`UID ${user} chưa được cấp quyền trong database này.`)
    if (!account.active) throw new Error(`UID ${user} có vai trò ${account.role} và đang bị vô hiệu hóa.`)
    console.log(`UID ${user} đang hoạt động với vai trò ${account.role}.`)
    return
  }

  const result = await getPool().query(
    `insert into app_users (auth_user_id, display_name, role)
     values ($1,$2,$3)
     on conflict (auth_user_id) do update set display_name=excluded.display_name, role=excluded.role, active=true, updated_at=now()
     where not $4::boolean`,
    [user, grant.name, grant.role, insertOnly],
  )
  console.log(result.rowCount === 0 ? 'Đã dùng quyền hiện có của tài khoản.' : `Provisioned ${user} as ${grant.role}`)
}

bootstrap().catch((error: unknown) => {
  if (error instanceof z.ZodError) {
    console.error(error.issues.map((issue) => issue.message).join('\n'))
  } else if (error instanceof Error && 'code' in error && error.code === '42P01') {
    console.error('Database chưa có bảng app_users. Chạy npm run db:migrate tại thư mục gốc rồi thử lại.')
  } else {
    console.error(error instanceof Error ? error.message : String(error))
  }
  process.exitCode = 1
}).finally(closePool)
