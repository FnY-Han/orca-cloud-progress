import type {
  BoardCounts,
  BoardSnapshot,
  BridgeCard,
  FileCardItem,
  LiveKey,
  StepItem,
  TaskGroup,
  VersionItem
} from './protocol'

const REVIEW_WINDOW_MS = 24 * 3600 * 1000
const PICKUP_OVERDUE_SEC = 15 * 60
const RENDER_STALL_SEC = 25 * 60

const MODE_LABELS: Record<string, string> = {
  video: '视频',
  gzh: '公众号',
  daily: '日更文章',
  article: '文章',
  page: '网页',
  general: '通用'
}

const ACTION_STAGES = new Set([
  '发件异常',
  '门铃异常',
  '硬检或收件失败',
  '复拉失败',
  '旧登记待核齐套',
  '旧登记待核对'
])

export function formatDuration(seconds: number | null | undefined, compact = false): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return ''
  const s = Math.round(seconds)
  if (s < 60) return compact ? `${s}秒` : `${s} 秒`
  const m = Math.floor(s / 60)
  const sec = s % 60
  if (m < 60) {
    if (compact) return `${m}分钟`
    return m < 15 && sec > 0 ? `${m} 分 ${sec} 秒` : `${m} 分钟`
  }
  const h = Math.floor(m / 60)
  const remM = m % 60
  if (h < 24) {
    if (compact) return remM < 15 ? `${h}小时` : `${h}小时${remM}分`
    return remM > 0 ? `${h} 小时 ${remM} 分` : `${h} 小时`
  }
  const d = Math.floor(h / 24)
  const remH = h % 24
  if (compact) return remH === 0 ? `${d}天` : `${d}天${remH}小时`
  return remH > 0 ? `${d} 天 ${remH} 小时` : `${d} 天`
}

export function formatShortTime(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const now = new Date(nowMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const dDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const nowDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const diffDays = Math.round((nowDay - dDay) / 86400000)
  if (diffDays === 0) return `今天 ${hm}`
  if (diffDays === 1) return `昨天 ${hm}`
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
}

function normalizeJobSlug(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/^(?:render-out-|codex-out-|input-|bridge-in-)/, '')
    .replace(/^\d{8}-(?:\d{6}-)?/, '')
    .replace(/^(?:faststart\d*-|codex-|render-)/, '')
    .replace(/-(?:main|clean|mainguide|preview)$/, '')
}

function extractSlugFromText(text: string): string {
  const m = String(text || '').match(/(20\d{6}(?:-\d{6})?-[A-Za-z0-9][A-Za-z0-9_-]{3,})/)
  return m ? normalizeJobSlug(m[1]) : ''
}

function slugMatches(a: string, b: string): boolean {
  if (!a || !b || a.length < 6 || b.length < 6) return false
  return a === b || a.endsWith('-' + b) || b.endsWith('-' + a)
}

export function humanizeFailure(stage: string, failure: string | null | undefined): string {
  const raw = String(failure ?? '').trim()
  if (!raw) {
    if (stage === '发件异常') return '发往云端时中断，建议检查交接单后重新发单。'
    if (stage === '门铃异常') return '云端启动信号未确认，建议重推门铃。'
    return ''
  }
  const clean = raw.replace(/\s*\[[^\]]+:\d+\]\s*$/, '').trim()
  const low = clean.toLowerCase()
  if (low.includes('result.mp4') && (clean.includes('缺件') || clean.includes('空文件'))) {
    return '云端未产出主视频（result.mp4），可能渲染中途失败，建议查日志或重派。'
  }
  if (low.includes('delivery.md') && (clean.includes('缺件') || clean.includes('空文件'))) {
    return '云端缺少交付说明（DELIVERY.md），尚未齐套。'
  }
  if (clean.includes('缺件') || clean.includes('空文件')) {
    return `云端回件缺少预期文件（${clean}）。`
  }
  if (low.includes('sha-256') || low.includes('sha256')) {
    return '文件指纹与清单核对不一致，已自动拦截防坏片。'
  }
  if (clean.includes('隐私') || clean.includes('禁词') || clean.includes('红线') || low.includes('ip')) {
    return '内容触发隐私或红线词拦截，请修改后重发。'
  }
  if (
    clean.includes('视频探测') ||
    low.includes('faststart') ||
    low.includes('moov') ||
    clean.includes('音视频轨') ||
    clean.includes('首帧')
  ) {
    return '成片视频体检未通过（缺音轨、未做快启或首帧异常）。'
  }
  if (clean === 'ValueError' || clean === 'RuntimeError' || clean === 'TimeoutError' || clean === 'OSError') {
    if (stage === '发件异常') {
      return '发件阶段校验或上传中断（常见原因：网络抖动、参数冲突或脱敏拦截），建议重新发单。'
    }
    return '本机收件校验或远端接口中断，建议重拉或检查日志。'
  }
  return clean
}

function checksBrief(checks: any): string {
  if (!checks || typeof checks !== 'object') return ''
  const parts: string[] = []
  if (Array.isArray(checks['视频']) && checks['视频'].length > 0) {
    const v = checks['视频'][0]
    if (v && v.width && v.height) {
      const dur = typeof v.seconds === 'number' ? ` ${v.seconds.toFixed(1)}秒` : ''
      parts.push(`${v.width}×${v.height}${dur}`)
    }
  } else if (checks['分辨率']) {
    parts.push(String(checks['分辨率']))
  }
  if (checks['正文汉字']) parts.push(`${checks['正文汉字']} 字`)
  if (checks['齐套']) parts.push(`齐套 ${checks['齐套']} 件`)
  if (checks['隐私红线'] === '通过') parts.push('体检全绿')
  return parts.join(' · ')
}

function joinWinPath(dir: string, file: string): string {
  const sep = dir.endsWith('\\') || dir.endsWith('/') ? '' : '\\'
  return `${dir}${sep}${file.replace(/\//g, '\\')}`
}

function parentWinDir(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  return idx > 0 ? filePath.slice(0, idx) : filePath
}

function looksLikeFilePath(p: string): boolean {
  return /\.[a-z0-9]{2,5}$/i.test(p)
}

const SHARED_CONTAINER_DIRS = new Set(['ai-daily-articles', 'production', 'claude-bridge', '公众号文章'])

function describeKeyFile(
  name: string,
  job: string,
  checks?: any
): { prio: number; label: string; desc: string } | null {
  const low = name.toLowerCase()
  const isSample = job.toLowerCase().includes('sample') || job.toLowerCase().includes('demo')
  let vidHint = ''
  if (checks && typeof checks === 'object') {
    if (Array.isArray(checks['视频']) && checks['视频'].length > 0) {
      const v = checks['视频'][0]
      if (v && v.width && v.height) {
        const ori = v.height > v.width ? '竖屏' : '横屏'
        const dur = typeof v.seconds === 'number' ? ` · ${v.seconds.toFixed(1)}秒` : ''
        vidHint = `${ori} ${v.width}×${v.height}${dur}`
      }
    } else if (checks['分辨率']) {
      vidHint = String(checks['分辨率'])
    }
  }

  if (low.endsWith('.mp4')) {
    const label = isSample ? '首样视频成片' : '视频成片'
    const desc = vidHint ? `${vidHint}，点一下直接播放审看` : '成片视频，点一下直接播放审看'
    return { prio: 0, label, desc }
  }
  if (/\.(jpg|jpeg|png|webp)$/i.test(low)) {
    if (low.includes('safezone')) {
      return { prio: 2, label: '安全区检查图', desc: '叠加平台遮挡参考线，核对字幕和画面会不会被挡住' }
    }
    if (low.includes('keyframe') || low.includes('contact') || low.includes('frames')) {
      return { prio: 1, label: '分镜画面总览图', desc: '12 格关键帧拼图，一眼扫清全片构图与字幕' }
    }
    return { prio: 2, label: '画面预览图', desc: '成片关键画面截图，方便快速核对视觉' }
  }
  if (name === '终稿-完整预览页.html') {
    return { prio: 1, label: '完整排版预览页', desc: '浏览器打开直接看文章排版、配图和二维码效果' }
  }
  if (name === '终稿-公众号粘贴版.html') {
    return { prio: 2, label: '公众号后台粘贴版', desc: '打开全选复制，直接粘进微信公众平台编辑器' }
  }
  if (low.endsWith('.html') || low.endsWith('.htm')) {
    return { prio: 2, label: '网页预览版', desc: '浏览器打开直接查看成稿效果' }
  }
  if (low === 'article.md' || (low.endsWith('.md') && low !== 'delivery.md' && low !== 'readme.md')) {
    const words = checks && typeof checks === 'object' ? checks['正文汉字'] : null
    const desc = words ? `共 ${words} 字，完整图文正文可直接审稿` : '完整正文终稿，可直接审阅或复制'
    return { prio: 3, label: '文章终稿全文', desc }
  }
  if (low === 'delivery.md') {
    return { prio: 4, label: '云端交付说明', desc: '本次版本改动要点与云端自检摘要' }
  }
  return null
}

function buildFilesFromHashes(
  openDir: string | null,
  hashes: Record<string, string> | undefined,
  job: string,
  checks?: any
): FileCardItem[] {
  if (!openDir || !hashes || typeof hashes !== 'object') return []
  const names = Object.keys(hashes)
  const mp4s = names.filter((n) => n.toLowerCase().endsWith('.mp4'))
  let bestMp4: string | null = null
  if (mp4s.length > 0) {
    mp4s.sort((a, b) => {
      const am = a.toLowerCase().includes('main') ? 0 : a.toLowerCase() === 'result.mp4' ? 1 : 2
      const bm = b.toLowerCase().includes('main') ? 0 : b.toLowerCase() === 'result.mp4' ? 1 : 2
      return am - bm || a.localeCompare(b)
    })
    bestMp4 = mp4s[0]
  }

  const scored: Array<{ prio: number; name: string; label: string; desc: string }> = []
  for (const name of names) {
    const low = name.toLowerCase()
    if (
      low === 'sha256sums' ||
      low.endsWith('.agent.jpg') ||
      low.endsWith('.agent.png') ||
      low.endsWith('.log') ||
      low.endsWith('.json')
    ) {
      continue
    }
    if (low.endsWith('.mp4') && bestMp4 && name !== bestMp4) continue
    const meta = describeKeyFile(name, job, checks)
    if (!meta) continue
    scored.push({ prio: meta.prio, name, label: meta.label, desc: meta.desc })
  }

  scored.sort((a, b) => a.prio - b.prio || a.name.localeCompare(b.name))
  return scored.slice(0, 3).map((item) => {
    const idx = item.name.lastIndexOf('.')
    const ext = idx >= 0 ? item.name.slice(idx + 1).toUpperCase() : 'FILE'
    return {
      name: item.name,
      label: item.label,
      desc: item.desc,
      ext,
      path: joinWinPath(openDir, item.name),
      sizeKb: 0,
      isImage: /^(JPG|JPEG|PNG|WEBP)$/.test(ext)
    }
  })
}

function baseFolderName(winPath: string): string {
  const cleaned = String(winPath || '').trim().replace(/[\\/]+$/, '')
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'))
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned
}

function cleanProjectDisplayName(projectDir: string, fallbackTitle: string): string {
  const name = baseFolderName(projectDir)
  if (name && !SHARED_CONTAINER_DIRS.has(name.toLowerCase())) {
    const cleaned = name.replace(/^\d{4}-?\d{2}-?\d{2}-/, '').trim()
    return cleaned || name
  }
  return fallbackTitle
}

function projectMergeKey(card: BridgeCard, knownSlugToProj: Map<string, string>): string {
  const proj = String(card.projectDir || '').trim()
  const base = baseFolderName(proj).toLowerCase()
  if (proj && card.mode !== 'daily' && !SHARED_CONTAINER_DIRS.has(base)) {
    return `proj:${proj.toLowerCase()}`
  }
  const slug = normalizeJobSlug(card.job)
  const core = slug.replace(/-(?:demo|full|sample\d*|v\d+|auto\d+).*$/, '')
  for (const [kSlug, pkey] of knownSlugToProj.entries()) {
    if (slugMatches(slug, kSlug) || (core.length >= 6 && slugMatches(core, kSlug))) {
      return pkey
    }
  }
  return `job:${card.job}`
}

function mergeProjectCards(rawCards: BridgeCard[]): BridgeCard[] {
  const knownSlugToProj = new Map<string, string>()
  for (const c of rawCards) {
    const proj = String(c.projectDir || '').trim()
    const base = baseFolderName(proj).toLowerCase()
    if (proj && c.mode !== 'daily' && !SHARED_CONTAINER_DIRS.has(base)) {
      const pkey = `proj:${proj.toLowerCase()}`
      const slug = normalizeJobSlug(c.job)
      if (slug.length >= 6) {
        knownSlugToProj.set(slug, pkey)
        const core = slug.replace(/-(?:demo|full|sample\d*|v\d+|auto\d+).*$/, '')
        if (core.length >= 6) knownSlugToProj.set(core, pkey)
      }
    }
  }

  const buckets = new Map<string, BridgeCard[]>()
  for (const c of rawCards) {
    const key = projectMergeKey(c, knownSlugToProj)
    const list = buckets.get(key)
    if (list) list.push(c)
    else buckets.set(key, [c])
  }

  const prio: Record<TaskGroup, number> = {
    running: 0,
    action_needed: 1,
    pending_review: 2,
    completed: 3
  }
  const merged: BridgeCard[] = []

  for (const [key, items] of buckets.entries()) {
    if (items.length === 1) {
      merged.push({ ...items[0], versionCount: 1, versions: [], filesSourceLabel: '' })
      continue
    }

    const itemsSorted = [...items].sort((a, b) => b.sortTs - a.sortTs || prio[a.group] - prio[b.group] || a.job.localeCompare(b.job))
    const activeSorted = [...items].sort((a, b) => prio[a.group] - prio[b.group] || b.sortTs - a.sortTs || a.job.localeCompare(b.job))
    const lead: BridgeCard = { ...activeSorted[0] }
    const latestWithFiles = itemsSorted.find((x) => x.files.length > 0) || null
    let filesSourceLabel = ''

    if (lead.files.length === 0 && latestWithFiles) {
      lead.files = latestWithFiles.files
      lead.primaryFile = latestWithFiles.primaryFile
      lead.primaryLabel = latestWithFiles.primaryLabel
      lead.openDir = latestWithFiles.openDir || lead.openDir
      filesSourceLabel = `来自最近已出片版本：${latestWithFiles.title}`
    }

    const projName = cleanProjectDisplayName(lead.projectDir, lead.title)
    lead.versionCount = itemsSorted.length
    if (key.startsWith('proj:')) {
      lead.title = projName
      lead.subtitle = `当前：${activeSorted[0].title} · ${activeSorted[0].subtitle}`
      if (latestWithFiles && latestWithFiles.job !== lead.job) {
        lead.subtitle += `（已有「${latestWithFiles.title}」成片可看）`
      }
    }

    lead.versions = itemsSorted.map((v): VersionItem => ({
      job: v.job,
      title: v.title,
      group: v.group,
      liveLabel: v.liveLabel,
      timeText: v.timeText,
      hasFiles: v.files.length > 0,
      primaryFile: v.primaryFile,
      primaryLabel: v.primaryLabel,
      openDir: v.openDir,
      isCurrent: v.job === lead.job
    }))
    lead.filesSourceLabel = filesSourceLabel
    merged.push(lead)
  }

  return merged
}

export function normalizeFromApi(apiData: Record<string, any>): BoardSnapshot {
  const rawCards = Array.isArray(apiData.cards) ? apiData.cards : []
  const cards: BridgeCard[] = rawCards.map((c: Record<string, any>) => {
    const group: TaskGroup = ['pending_review', 'action_needed', 'running', 'completed'].includes(c.group)
      ? c.group
      : 'completed'
    const liveKey: LiveKey = [
      'waiting_pickup',
      'claude_coding',
      'rendering',
      'ready_review',
      'failed_stuck'
    ].includes(c.live_key)
      ? c.live_key
      : 'ready_review'
    const steps: StepItem[] = Array.isArray(c.steps)
      ? c.steps.map((s: any, i: number) => ({
          id: String(s.id ?? `step-${i}`),
          label: String(s.label ?? ''),
          state: (['done', 'active', 'pending', 'failed'].includes(s.state) ? s.state : 'pending') as StepItem['state']
        }))
      : []
    const files: FileCardItem[] = Array.isArray(c.files)
      ? c.files.map((f: any) => {
          const name = String(f.name ?? '')
          const fallbackMeta = describeKeyFile(name, String(c.job ?? ''))
          return {
            name,
            label: String(f.label ?? fallbackMeta?.label ?? name),
            desc: String(f.desc ?? fallbackMeta?.desc ?? '点击直接打开查看'),
            ext: String(f.ext ?? 'FILE'),
            path: String(f.path ?? ''),
            sizeKb: typeof f.size_kb === 'number' ? f.size_kb : 0,
            isImage: Boolean(f.is_image)
          }
        })
      : []
    const versions: VersionItem[] = Array.isArray(c.versions)
      ? c.versions.map((v: any) => ({
          job: String(v.job ?? ''),
          title: String(v.title ?? v.job ?? ''),
          group: (['pending_review', 'action_needed', 'running', 'completed'].includes(v.group)
            ? v.group
            : 'completed') as TaskGroup,
          liveLabel: String(v.live_label ?? ''),
          timeText: String(v.time_text ?? ''),
          hasFiles: Boolean(v.has_files),
          primaryFile: typeof v.primary_file === 'string' ? v.primary_file : null,
          primaryLabel: String(v.primary_label ?? ''),
          openDir: typeof v.open_dir === 'string' ? v.open_dir : null,
          isCurrent: Boolean(v.is_current)
        }))
      : []
    return {
      job: String(c.job ?? ''),
      title: String(c.title ?? c.job ?? ''),
      subtitle: String(c.subtitle ?? c.live_detail ?? c.stage_text ?? ''),
      group,
      stage: String(c.stage ?? ''),
      stageText: String(c.stage_text ?? c.live_detail ?? ''),
      liveStep: typeof c.live_step === 'number' ? c.live_step : 4,
      liveKey,
      liveLabel: String(c.live_label ?? c.stage ?? ''),
      liveDetail: String(c.live_detail ?? c.stage_text ?? ''),
      liveSince: typeof c.live_since === 'string' ? c.live_since : null,
      livePulse: Boolean(c.live_pulse),
      waitOverdue: Boolean(c.wait_overdue),
      refHint: String(c.ref_hint ?? ''),
      steps,
      files,
      filesSourceLabel: String(c.files_source_label ?? ''),
      versionCount: typeof c.version_count === 'number' ? c.version_count : Math.max(1, versions.length),
      versions,
      mode: String(c.mode ?? ''),
      modeLabel: String(c.mode_label ?? '任务'),
      origin: String(c.origin ?? ''),
      originBot: String(c.origin_bot ?? ''),
      originChat: String(c.origin_chat ?? ''),
      projectDir: String(c.project_dir ?? ''),
      sent: typeof c.sent === 'string' ? c.sent : null,
      returned: typeof c.returned === 'string' ? c.returned : null,
      ageBadge: String(c.age_badge ?? ''),
      timeText: String(c.time_text ?? ''),
      issueText: String(c.issue_text ?? ''),
      rawFailure: String(c.raw_failure ?? ''),
      checksBrief: String(c.checks_brief ?? ''),
      openDir: typeof c.open_dir === 'string' ? c.open_dir : null,
      primaryFile: typeof c.primary_file === 'string' ? c.primary_file : null,
      primaryLabel: String(c.primary_label ?? ''),
      cloudSession: typeof c.cloud_session === 'string' ? c.cloud_session : null,
      renderUrl: typeof c.render_url === 'string' ? c.render_url : null,
      actionsUrl: typeof c.actions_url === 'string' ? c.actions_url : null,
      canRetry: Boolean(c.can_retry ?? group === 'action_needed'),
      canJump: Boolean(c.can_jump ?? (c.origin_chat || c.project_dir || (c.origin_bot && c.origin_bot !== 'project'))),
      canSendFeedback: Boolean(c.origin_chat),
      reviewed: false,
      reviewToken: String(c.returned || c.stage || ''),
      sortTs: typeof c.sort_ts === 'number' ? c.sort_ts : 0
    }
  })

  const counts: BoardCounts = {
    pending_review: cards.filter((c) => c.group === 'pending_review').length,
    action_needed: cards.filter((c) => c.group === 'action_needed').length,
    running: cards.filter((c) => c.group === 'running').length,
    completed: cards.filter((c) => c.group === 'completed').length
  }

  return {
    source: 'api',
    serviceLabel: String(apiData.service || '本机实时在线'),
    online: true,
    updatedAt: String(apiData.last_poll || apiData.heartbeat || new Date().toISOString()),
    cadenceLabel: String(apiData.cadence_label || '每 15 秒同步'),
    showCompleted: true,
    counts,
    cards
  }
}

export function normalizeFromJobsJson(
  db: Record<string, any>,
  nowMs: number = Date.now(),
  fallbackReason?: string
): BoardSnapshot {
  const jobs = db && typeof db.jobs === 'object' && db.jobs ? db.jobs : {}
  const telemetry = db && typeof db.cloud_telemetry === 'object' && db.cloud_telemetry ? db.cloud_telemetry : {}
  const runs: any[] = Array.isArray(telemetry.runs) ? telemetry.runs : []
  const renderCommits: any[] = Array.isArray(telemetry.render_commits) ? telemetry.render_commits : []

  const successDurs: number[] = []
  for (const run of runs) {
    if (String(run.workflow || '').toLowerCase() !== 'render') continue
    if (run.status === 'completed' && run.conclusion === 'success') {
      const s = Date.parse(run.started_at || run.created_at || '')
      const u = Date.parse(run.updated_at || '')
      if (Number.isFinite(s) && Number.isFinite(u)) {
        const sec = (u - s) / 1000
        if (sec >= 15 && sec <= 7200) successDurs.push(sec)
      }
    }
  }
  successDurs.sort((a, b) => a - b)
  const refRenderSec = successDurs.length ? successDurs[Math.floor(successDurs.length / 2)] : null
  const refHint = refRenderSec ? `上次同类约 ${formatDuration(refRenderSec)}` : ''

  const cards: BridgeCard[] = []

  for (const [job, rawRow] of Object.entries(jobs)) {
    const r = (rawRow || {}) as Record<string, any>
    const route = (r.route || {}) as Record<string, any>
    const stage = String(r.stage ?? '')
    const mode = String(route.mode ?? '')
    const modeLabel = MODE_LABELS[mode] || (r.orphan ? '兜底' : '任务')
    const title = String(route.title || job)
    const sent = typeof r.sent === 'string' ? r.sent : typeof r.created === 'string' ? r.created : null
    const returned = typeof r.returned === 'string' ? r.returned : null
    const sentMs = sent ? Date.parse(sent) : NaN
    const retMs = returned ? Date.parse(returned) : NaN
    const minTs = Number.isFinite(sentMs) ? sentMs - 180000 : 0
    const jobSlug = normalizeJobSlug(job)

    const matchedRun = runs.find((run) => {
      const wf = String(run.workflow || '').toLowerCase()
      if (wf !== 'render' && wf !== 'codex-task') return false
      if (!slugMatches(jobSlug, extractSlugFromText(run.title || ''))) return false
      const rs = Date.parse(run.started_at || run.created_at || '')
      if (minTs && Number.isFinite(rs) && rs < minTs) return false
      return true
    })
    const matchedCommit = renderCommits.find((cm) => {
      if (!slugMatches(jobSlug, extractSlugFromText(cm.message || ''))) return false
      const cd = Date.parse(cm.date || '')
      if (minTs && Number.isFinite(cd) && cd < minTs) return false
      return true
    })

    const runStatus = String(matchedRun?.status || '')
    const runConcl = String(matchedRun?.conclusion || '')
    const runStarted: string | null = matchedRun?.started_at || matchedRun?.created_at || null
    const runUpdated: string | null = matchedRun?.updated_at || null
    const runUrl: string | null = matchedRun?.url || null
    const runStartMs = runStarted ? Date.parse(runStarted) : NaN
    const runUpdMs = runUpdated ? Date.parse(runUpdated) : NaN
    const runDurSec = Number.isFinite(runStartMs)
      ? Math.max(0, ((runStatus === 'completed' && Number.isFinite(runUpdMs) ? runUpdMs : nowMs) - runStartMs) / 1000)
      : null

    const recentRet = Number.isFinite(retMs) && nowMs - retMs <= REVIEW_WINDOW_MS
    let group: TaskGroup = 'completed'
    let liveStep = 4
    let liveKey: LiveKey = 'ready_review'
    let liveLabel = '已完成归档'
    let liveDetail = '已完成历史归档'
    let liveSince: string | null = returned
    let livePulse = false
    let waitOverdue = false
    let issueText = ''

    if (stage === '待回传' || stage === '兜底待回传') {
      group = 'pending_review'
      liveLabel = '已出片待审核'
      liveDetail = '已自动双存校验完成，点开直接看成片'
    } else if (stage === '已回传' || stage === '兜底已回传') {
      group = recentRet && !r.manual_delivery ? 'pending_review' : 'completed'
      liveLabel = group === 'pending_review' ? '已出片待审核' : '已完成归档'
      liveDetail = group === 'pending_review' ? '已自动拉回并通过体检，点开直接看成片' : '已自动回传并归档'
    } else if (
      stage === '人工已交付' ||
      stage === '历史已回传' ||
      stage === '已自动重派' ||
      stage === '已有新版替代' ||
      (stage === '未登记回件' && !(recentRet && route.job))
    ) {
      group = 'completed'
      liveLabel = stage === '已自动重派' ? '已自动重派' : stage === '已有新版替代' ? '已有新版替代' : '已完成归档'
      liveDetail =
        stage === '已自动重派'
          ? `已自动重派新单：${String(r.auto_retried_to || '')}`
          : stage === '已有新版替代'
            ? `已有新版替代（${String(r.superseded_by || '')}）`
            : stage === '人工已交付'
              ? '已人工交付归档'
              : '已完成归档'
    } else if (stage === '未登记回件' && recentRet && route.job) {
      group = 'pending_review'
      liveLabel = '已出片待审核'
      liveDetail = '收到未登记云端回件，已隔离保存待确认'
    } else if (ACTION_STAGES.has(stage) || r.failure) {
      const rawFail = String(r.failure ?? '').toLowerCase()
      if (
        matchedRun &&
        runStatus === 'completed' &&
        runConcl === 'success' &&
        rawFail.includes('delivery.md') &&
        Number.isFinite(runUpdMs) &&
        nowMs - runUpdMs <= 15 * 60 * 1000
      ) {
        group = 'running'
        liveStep = 3
        liveKey = 'rendering'
        liveLabel = '刚出完片·等交付单'
        liveDetail = `云端渲染已完成（${formatDuration(runDurSec)}），正等云端提交 DELIVERY.md 后自动双存`
        liveSince = runUpdated || runStarted
        livePulse = true
      } else {
        group = 'action_needed'
        liveStep = 5
        liveKey = 'failed_stuck'
        const baseIssue = humanizeFailure(stage, r.failure)
        if (matchedRun && runStatus === 'completed' && ['failure', 'timed_out', 'cancelled'].includes(runConcl)) {
          const durCompact = formatDuration(runDurSec, true)
          const conclCn = runConcl === 'timed_out' ? '渲染超时' : runConcl === 'cancelled' ? '渲染取消' : '渲染失败'
          liveLabel = durCompact ? `${conclCn} ${durCompact}` : conclCn
          issueText = durCompact ? `云端${conclCn}（跑了 ${durCompact}），${baseIssue}` : `云端${conclCn}，${baseIssue}`
        } else {
          liveLabel = stage === '发件异常' ? '发件中断' : stage === '门铃异常' ? '门铃未响' : '校验被拦'
          issueText = baseIssue
        }
        liveDetail = issueText
        liveSince = runUpdated || sent
      }
    } else if (matchedRun && runStatus === 'in_progress') {
      if (runDurSec != null && runDurSec >= RENDER_STALL_SEC) {
        const durCompact = formatDuration(runDurSec, true)
        group = 'action_needed'
        liveStep = 5
        liveKey = 'failed_stuck'
        liveLabel = `渲染卡住 ${durCompact}`
        issueText = `渲染已持续 ${durCompact} 超过 25 分钟阈值，疑似卡死，建议查日志。`
        liveDetail = issueText
        liveSince = runStarted
        waitOverdue = true
      } else {
        group = 'running'
        liveStep = 3
        liveKey = 'rendering'
        liveLabel = '正在渲染'
        liveDetail = `云端自检完成，渲染机终渲中 · 已跑 ${formatDuration(runDurSec) || '刚刚开始'}${refHint ? `（${refHint}）` : ''}`
        liveSince = runStarted
        livePulse = true
      }
    } else if (matchedRun && runStatus === 'completed' && ['failure', 'timed_out', 'cancelled'].includes(runConcl)) {
      const durCompact = formatDuration(runDurSec, true)
      const conclCn = runConcl === 'timed_out' ? '渲染超时' : runConcl === 'cancelled' ? '渲染取消' : '渲染失败'
      group = 'action_needed'
      liveStep = 5
      liveKey = 'failed_stuck'
      liveLabel = durCompact ? `${conclCn} ${durCompact}` : conclCn
      issueText = durCompact ? `渲染跑了 ${durCompact} 后${conclCn}，未产出成片，请查日志或重派。` : `渲染${conclCn}，请查日志。`
      liveDetail = issueText
      liveSince = runUpdated || runStarted
    } else if (matchedRun && runStatus === 'completed' && runConcl === 'success') {
      group = 'running'
      liveStep = 3
      liveKey = 'rendering'
      liveLabel = '刚出完片·拉回中'
      liveDetail = `云端渲染已完成（${formatDuration(runDurSec)}），正在自动拉回本机`
      liveSince = runUpdated || runStarted
      livePulse = true
    } else if ((matchedRun && runStatus === 'queued') || matchedCommit || r.cloud_session) {
      group = 'running'
      liveStep = 2
      liveKey = 'claude_coding'
      liveLabel = '云端处理中'
      liveSince = matchedCommit?.date || runStarted || sent
      const actMs = liveSince ? Date.parse(liveSince) : NaN
      const actSec = Number.isFinite(actMs) ? Math.max(0, (nowMs - actMs) / 1000) : null
      liveDetail =
        runStatus === 'queued'
          ? `云端已提交工程，云端渲染排队中 · 已等 ${formatDuration(actSec)}`
          : `云端 Claude 正在写代码/准备中 · 已耗时 ${formatDuration(actSec)}`
      livePulse = true
    } else {
      const waitSec = Number.isFinite(sentMs) ? Math.max(0, (nowMs - sentMs) / 1000) : 0
      waitOverdue = waitSec >= PICKUP_OVERDUE_SEC
      group = 'running'
      liveStep = 1
      liveKey = 'waiting_pickup'
      liveLabel = waitOverdue ? '等接单超时' : '等云端接单'
      liveDetail = waitOverdue
        ? `门铃已响，但已等待 ${formatDuration(waitSec)} 仍无云端接单动静`
        : `门铃已响，等待云端接单 · 已等 ${formatDuration(waitSec) || '刚刚'}`
      liveSince = sent
      livePulse = true
      if (waitOverdue) issueText = '已等待超 15 分钟尚未见云端动静，建议去云端确认。'
    }

    const deliveryCands = [r.project_delivery, r.path, r.project_path, r.bridge_path].filter(
      (v): v is string => typeof v === 'string' && v.trim().length > 0
    )
    let openDir: string | null = null
    let primaryFile: string | null = null
    let hasDeliveryDir = false
    for (const cand of deliveryCands) {
      hasDeliveryDir = true
      if (looksLikeFilePath(cand)) {
        if (!primaryFile) primaryFile = cand
        if (!openDir) openDir = parentWinDir(cand)
      } else if (!openDir) {
        openDir = cand
        break
      }
    }
    if (!openDir && typeof route.project === 'string' && route.project.trim()) {
      openDir = route.project
    }

    const files = hasDeliveryDir ? buildFilesFromHashes(openDir, r.hashes, job, r.checks) : []
    if (!primaryFile && files.length > 0) {
      primaryFile = files[0].path
    }
    const primaryLabel = primaryFile
      ? primaryFile.toLowerCase().endsWith('.mp4')
        ? '打开成片'
        : /\.(html|htm)$/i.test(primaryFile)
          ? '打开预览页'
          : '打开交付稿'
      : ''

    const checksTxt = checksBrief(r.checks)
    const sentShort = formatShortTime(sent, nowMs)
    const retShort = formatShortTime(returned, nowMs)
    const isVideo = mode === 'video'
    const runDurTxt = formatDuration(runDurSec)

    const steps: StepItem[] =
      liveKey === 'ready_review'
        ? [
            { id: 'send', label: sentShort ? `发件与门铃触发（${sentShort}）` : '发件与门铃触发', state: 'done' },
            { id: 'code', label: isVideo ? '云端 Claude 接单与写工程' : '云端 Claude 接单与撰写', state: 'done' },
            { id: 'render', label: isVideo ? '渲染机出片' : '云端推送回件至 outbox', state: 'done' },
            {
              id: 'pull',
              label: checksTxt ? `本机自动拉回与双存体检（${checksTxt}）` : '本机自动拉回与双存体检',
              state: 'done'
            },
            {
              id: 'review',
              label: retShort ? `人工验收交付（${retShort}）` : '人工验收交付',
              state: group === 'completed' ? 'done' : 'active'
            }
          ]
        : liveKey === 'rendering'
          ? [
              { id: 'send', label: sentShort ? `发件与门铃触发（${sentShort}）` : '发件与门铃触发', state: 'done' },
              { id: 'code', label: '云端自检完成，已提交渲染工程', state: 'done' },
              {
                id: 'render',
                label: runDurTxt ? `渲染机正在出片（已渲染 ${runDurTxt}）` : '渲染机正在出片',
                state: 'active'
              },
              { id: 'pull', label: '本机自动拉回与双存体检', state: 'pending' },
              { id: 'review', label: '人工验收成片', state: 'pending' }
            ]
          : liveKey === 'claude_coding'
            ? [
                { id: 'send', label: sentShort ? `发件与门铃触发（${sentShort}）` : '发件与门铃触发', state: 'done' },
                { id: 'code', label: liveDetail, state: 'active' },
                { id: 'render', label: isVideo ? '渲染机出片' : '云端推送回件至 outbox', state: 'pending' },
                { id: 'pull', label: '本机自动拉回与双存体检', state: 'pending' },
                { id: 'review', label: '人工验收交付', state: 'pending' }
              ]
            : liveKey === 'waiting_pickup'
              ? [
                  { id: 'send', label: sentShort ? `发件与门铃触发（${sentShort}）` : '发件与门铃触发', state: 'done' },
                  { id: 'code', label: liveDetail, state: 'active' },
                  { id: 'render', label: isVideo ? '渲染机出片' : '云端推送回件至 outbox', state: 'pending' },
                  { id: 'pull', label: '本机自动拉回与双存体检', state: 'pending' },
                  { id: 'review', label: '人工验收交付', state: 'pending' }
                ]
              : [
                  {
                    id: 'send',
                    label: stage === '发件异常' ? `发件中断：${issueText}` : '发件与门铃触发',
                    state: stage === '发件异常' ? 'failed' : 'done'
                  },
                  {
                    id: 'code',
                    label: isVideo ? '云端 Claude 接单与写工程' : '云端 Claude 接单与撰写',
                    state: stage === '发件异常' ? 'pending' : 'done'
                  },
                  {
                    id: 'render',
                    label:
                      stage === '发件异常'
                        ? isVideo
                          ? '渲染机出片'
                          : '云端推送回件'
                        : `${liveLabel}：${issueText}`,
                    state: stage === '发件异常' ? 'pending' : 'failed'
                  },
                  { id: 'pull', label: '本机自动拉回与双存体检', state: 'pending' },
                  { id: 'review', label: '人工验收交付', state: 'pending' }
                ]

    const elapsedSec =
      typeof r.elapsed === 'number'
        ? r.elapsed
        : Number.isFinite(sentMs) && Number.isFinite(retMs)
          ? Math.max(0, (retMs - sentMs) / 1000)
          : null
    const runningSec = Number.isFinite(sentMs) ? Math.max(0, (nowMs - sentMs) / 1000) : null
    const ageBadge =
      group === 'running' || group === 'action_needed'
        ? formatDuration(runningSec, true)
        : formatShortTime(returned, nowMs)
    const timeText =
      group === 'running'
        ? `已跑 ${formatDuration(runningSec) || '刚刚'}`
        : group === 'action_needed'
          ? `等待 ${formatDuration(runningSec) || '需处理'}`
          : [retShort ? `完成 ${retShort}` : '', elapsedSec != null ? `用时 ${formatDuration(elapsedSec)}` : '']
              .filter(Boolean)
              .join(' · ') || '历史记录'

    const subtitle =
      group === 'pending_review'
        ? checksTxt
          ? `${checksTxt} · 已拉回待审核`
          : liveDetail
        : group === 'action_needed'
          ? issueText || liveDetail
          : liveDetail

    const session = typeof r.cloud_session === 'string' ? r.cloud_session : ''
    const cloudSession = /^https:\/\/claude\.ai\/(?:chat|code)\/[a-zA-Z0-9_-]+$/.test(session) ? session : null
    const sortTs = Number.isFinite(retMs) ? retMs / 1000 : Number.isFinite(sentMs) ? sentMs / 1000 : 0

    const originBot = String(route.bot || r.inferred_route?.bot || '')
    const originChat = String(route.chat || r.inferred_route?.chat || '')
    const projectDir = String(route.project || r.inferred_route?.project || '')

    cards.push({
      job,
      title,
      subtitle,
      group,
      stage,
      stageText: liveDetail,
      liveStep,
      liveKey,
      liveLabel,
      liveDetail,
      liveSince,
      livePulse,
      waitOverdue,
      refHint,
      steps,
      files,
      filesSourceLabel: '',
      versionCount: 1,
      versions: [],
      mode,
      modeLabel,
      origin: originBot === 'project' ? '项目车间' : originBot || '本地归档',
      originBot,
      originChat,
      projectDir,
      sent,
      returned,
      ageBadge,
      timeText,
      issueText,
      rawFailure: String(r.failure ?? ''),
      checksBrief: checksTxt,
      openDir,
      primaryFile,
      primaryLabel,
      cloudSession,
      renderUrl: runUrl,
      actionsUrl: null,
      canRetry: Boolean(route.job && group === 'action_needed'),
      canJump: Boolean(originChat || projectDir || (originBot && originBot !== 'project')),
      canSendFeedback: Boolean(originChat),
      reviewed: false,
      reviewToken: String(returned || stage || ''),
      sortTs
    })
  }

  const mergedCards = mergeProjectCards(cards)

  const order: Record<TaskGroup, number> = {
    pending_review: 0,
    action_needed: 1,
    running: 2,
    completed: 3
  }
  mergedCards.sort(
    (a, b) =>
      order[a.group] - order[b.group] ||
      (a.group === 'running' ? b.liveStep - a.liveStep : 0) ||
      b.sortTs - a.sortTs ||
      a.job.localeCompare(b.job)
  )

  const counts: BoardCounts = {
    pending_review: mergedCards.filter((c) => c.group === 'pending_review').length,
    action_needed: mergedCards.filter((c) => c.group === 'action_needed').length,
    running: mergedCards.filter((c) => c.group === 'running').length,
    completed: mergedCards.filter((c) => c.group === 'completed').length
  }

  return {
    source: 'file',
    serviceLabel: '本地 jobs.json 快照',
    online: false,
    updatedAt: new Date(nowMs).toISOString(),
    cadenceLabel: fallbackReason || '本地服务离线 · 已读本地状态',
    showCompleted: true,
    counts,
    cards: mergedCards
  }
}

export interface ReviewRecord {
  token: string
  at: string
  reopened?: boolean
}

export function applyReviewState(
  snap: BoardSnapshot,
  records: Record<string, ReviewRecord>,
  showCompleted: boolean
): BoardSnapshot {
  const cards = snap.cards.map((card) => {
    const rec = records[card.job]
    const isReviewed = Boolean(rec && !rec.reopened && rec.token === card.reviewToken)
    const isReopened = Boolean(rec && rec.reopened)

    if (card.group === 'pending_review' && isReviewed) {
      return {
        ...card,
        group: 'completed' as TaskGroup,
        reviewed: true,
        liveLabel: '已确认审完',
        subtitle: card.checksBrief ? `${card.checksBrief} · 你已确认审完` : '你已确认审完归档',
        steps: card.steps.map((s) => (s.id === 'review' ? { ...s, state: 'done' as const } : s))
      }
    }
    if (card.group === 'completed' && isReopened && card.stage !== '已自动重派' && card.stage !== '已有新版替代') {
      return {
        ...card,
        group: 'pending_review' as TaskGroup,
        reviewed: false,
        liveLabel: '已移回待审核',
        steps: card.steps.map((s) => (s.id === 'review' ? { ...s, state: 'active' as const } : s))
      }
    }
    return { ...card, reviewed: isReviewed }
  })

  const order: Record<TaskGroup, number> = {
    pending_review: 0,
    action_needed: 1,
    running: 2,
    completed: 3
  }
  cards.sort(
    (a, b) =>
      order[a.group] - order[b.group] ||
      (a.group === 'running' ? b.liveStep - a.liveStep : 0) ||
      b.sortTs - a.sortTs ||
      a.job.localeCompare(b.job)
  )

  return {
    ...snap,
    showCompleted,
    cards,
    counts: {
      pending_review: cards.filter((c) => c.group === 'pending_review').length,
      action_needed: cards.filter((c) => c.group === 'action_needed').length,
      running: cards.filter((c) => c.group === 'running').length,
      completed: cards.filter((c) => c.group === 'completed').length
    }
  }
}
