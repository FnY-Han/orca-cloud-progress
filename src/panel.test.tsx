import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panel from './panel'
import type { BoardSnapshot } from './protocol'

const SAMPLE_SNAPSHOT: BoardSnapshot = {
  source: 'api',
  serviceLabel: '本机实时在线',
  online: true,
  updatedAt: '2026-04-12T10:20:00+08:00',
  cadenceLabel: '每 15 秒同步',
  showCompleted: true,
  counts: { pending_review: 1, action_needed: 0, running: 0, completed: 0 },
  cards: [
    {
      job: 'demo-job-review',
      title: '新品发布竖屏首样 v3',
      subtitle: '1080×1920 15.2秒 · 体检全绿 · 已拉回待审核',
      group: 'pending_review',
      stage: '已回传',
      stageText: '已自动拉回本地并通过校验',
      liveStep: 4,
      liveKey: 'ready_review',
      liveLabel: '已出片待审核',
      liveDetail: '已自动拉回本地并通过校验',
      liveSince: '2026-04-12T10:02:00+08:00',
      livePulse: false,
      waitOverdue: false,
      refHint: '',
      steps: [
        { id: 'send', label: '发件与门铃触发', state: 'done' },
        { id: 'review', label: '人工验收成片', state: 'active' }
      ],
      files: [
        {
          name: 'sample-Main.mp4',
          label: '首样视频成片',
          desc: '竖屏 1080×1920 · 15.2秒，点一下直接播放审看',
          ext: 'MP4',
          path: '/tmp/demo/sample-Main.mp4',
          sizeKb: 16420,
          isImage: false
        }
      ],
      filesSourceLabel: '',
      versionCount: 2,
      versions: [
        {
          job: 'demo-job-review',
          title: '新品发布竖屏首样 v3',
          group: 'pending_review',
          liveLabel: '已出片待审核',
          timeText: '完成 今天 10:02',
          hasFiles: true,
          primaryFile: '/tmp/demo/sample-Main.mp4',
          primaryLabel: '打开成片',
          openDir: '/tmp/demo',
          isCurrent: true
        },
        {
          job: 'demo-job-old',
          title: '新品发布竖屏首样 v2',
          group: 'completed',
          liveLabel: '已完成归档',
          timeText: '完成 昨天 22:10',
          hasFiles: false,
          primaryFile: null,
          primaryLabel: '',
          openDir: '/tmp/demo',
          isCurrent: false
        }
      ],
      mode: 'video',
      modeLabel: '视频',
      origin: '视频车间',
      originBot: 'project',
      originChat: 'demo-chat-id',
      projectDir: '/tmp/demo',
      sent: '2026-04-12T09:36:00+08:00',
      returned: '2026-04-12T10:02:00+08:00',
      ageBadge: '今天 10:02',
      timeText: '完成 今天 10:02',
      issueText: '',
      rawFailure: '',
      checksBrief: '1080×1920 15.2秒',
      openDir: '/tmp/demo',
      primaryFile: '/tmp/demo/sample-Main.mp4',
      primaryLabel: '打开成片',
      cloudSession: null,
      renderUrl: null,
      actionsUrl: null,
      canRetry: false,
      canJump: true,
      canSendFeedback: true,
      reviewed: false,
      reviewToken: '2026-04-12T10:02:00+08:00',
      sortTs: 100
    }
  ]
}

let view: TestPanel | undefined
afterEach(async () => {
  if (view) {
    await view.unmount()
    view = undefined
  }
})

test('supports markReviewed without upload, jump to origin, and optional feedback send', async () => {
  const marked: string[] = []
  const jumped: string[] = []

  const host = mockHost({
    requests: {
      'bridge.snapshot': () => SAMPLE_SNAPSHOT,
      'bridge.markReviewed': (input: { job: string }) => {
        marked.push(input.job)
        return { ok: true, message: '已确认审完并归档' }
      },
      'bridge.jumpToOrigin': (input: { job: string }) => {
        jumped.push(input.job)
        return { ok: true, message: '已切到项目：视频车间' }
      }
    }
  })

  view = await mount(panel, { host })
  await view.press({ text: /新品发布竖屏首样 v3/ })

  await view.press({ text: '跳到原项目/对话' })
  assert.deepEqual(jumped, ['demo-job-review'])

  await view.press({ text: '满意·确认已审' })
  assert.deepEqual(marked, ['demo-job-review'])

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
})
