type Props = {
  caseId: number
}

export default function ClaimCaseAttachmentsStep({ caseId }: Props) {
  return (
    <section className="claim-case-step claim-case-step--placeholder" aria-label="첨부 단계">
      <p className="claim-case-step__placeholder">
        첨부자료 단계는 다음 작업(U2/U3)에서 연결됩니다. (청구 건 #{caseId})
      </p>
    </section>
  )
}