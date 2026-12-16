// STUB ONLY — LG U+ 웹팩스 기업연동형은 연동 가이드 수령 후 구현.
// 고객사에 LG 에이전트(호스트 모듈)를 설치하고, 에이전트가 DB 전송 큐 테이블을 폴링하는 방식으로 알려져 있으나
// 테이블·컬럼·API 스키마는 미확정이므로 여기서 추측 구현하지 않는다.

const FINAL_STATES = ['SUCCESS', 'FAILED', 'PARTIAL_SUCCESS', 'CANCELED']

const NOT_IMPLEMENTED_MSG =
  'LG U+ 팩스 연동은 아직 구현되지 않았습니다 (연동 가이드 대기).'

function notImplemented() {
  return Object.assign(new Error(NOT_IMPLEMENTED_MSG), {
    code: 'NOT_IMPLEMENTED',
    faxHttpStatus: 501,
  })
}

export class LguplusFaxProvider {
  getCapabilities() {
    return {
      real: false,
      stub: true,
      cancel: false,
      webhook: false,
      balance: false,
    }
  }

  normalizeStatus(value) {
    return [...FINAL_STATES, 'ACCEPTED', 'SENDING', 'SUBMITTING', 'QUEUED'].includes(
      value,
    )
      ? value
      : 'UNKNOWN'
  }

  estimateCost() {
    throw notImplemented()
  }

  getBalance() {
    throw notImplemented()
  }

  async sendFax() {
    throw notImplemented()
  }

  async getFaxStatus() {
    throw notImplemented()
  }
}