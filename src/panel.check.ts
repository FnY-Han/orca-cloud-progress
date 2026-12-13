import { defineCheck } from 'orca/testing'
import { createDemoSnapshot } from './demo'

const DEMO_SNAPSHOT = createDemoSnapshot(Date.parse('2026-04-12T10:20:00+08:00'))

export default defineCheck({
  list_view: {
    requests: {
      'bridge.snapshot': () => DEMO_SNAPSHOT
    }
  },
  detail_review: {
    persisted: {
      plugin: { 'bridge.selectedJob': 'demo-weekly-deep-article' }
    },
    requests: {
      'bridge.snapshot': () => DEMO_SNAPSHOT
    }
  },
  detail_running: {
    persisted: {
      plugin: { 'bridge.selectedJob': 'demo-product-launch-full' }
    },
    requests: {
      'bridge.snapshot': () => DEMO_SNAPSHOT
    }
  }
})
