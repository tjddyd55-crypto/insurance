type Props = {
  caseId: number
}

export default function ClaimCaseSignatureStep({ caseId }: Props) {
  return (
    <section className="claim-case-step claim-case-step--placeholder" aria-label="서명 단계">
      <p className="claim-case-step__placeholder">
        서명·동의 단계는 다음 작업(U2)에서 연결됩니다. (청구 건 #{caseId})
      </p>
    </section>
  )
}