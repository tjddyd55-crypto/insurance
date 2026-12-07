type Props = {
  caseId: number
}

export default function ClaimCaseReviewStep({ caseId }: Props) {
  return (
    <section className="claim-case-step claim-case-step--placeholder" aria-label="검토 단계">
      <p className="claim-case-step__placeholder">
        최종 검토·PDF 생성 단계는 다음 작업(U3)에서 연결됩니다. (청구 건 #{caseId})
      </p>
    </section>
  )
}