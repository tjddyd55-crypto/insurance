import type { ClaimCaseCommonData, ClaimCaseRecord, ClaimSignatureStatusItem } from '../api/claimCasesApi'
import { resolveEffectiveGuardianMode } from './claimCaseHelpers'

type ConsentTarget = { id: number; company: string; revision: string; state: string }

export type ClaimSignaturePersonRow = {
  key: string
  role: string
  name: string
  label: string
  targets: ConsentTarget[]
}

function personSlice(
  common: ClaimCaseCommonData,
  role: string,
): { name?: string; ssn?: string; phone?: string } | null | undefined {
  if (role === 'guardian') return common.guardian
  if (role === 'insured' || role === 'contractor' || role === 'beneficiary') {
    return common[role]
  }
  return undefined
}

function pushTarget(person: ClaimSignaturePersonRow, target: ConsentTarget) {
  if (!person.targets.some((item) => item.id === target.id)) {
    person.targets.push(target)
  }
}

export function buildClaimCaseSignatureOrderedPersons(
  commonData: ClaimCaseCommonData,
  caseRecord: ClaimCaseRecord,
  rows: ClaimSignatureStatusItem[],
): ClaimSignaturePersonRow[] {
  const savedCommonData = caseRecord.commonData
  const unifiedContractorGuardian = rows.some((row) =>
    row.requiredSigners.some((signer) => signer.unifiedWithRole === 'contractor'),
  )
  const insuredSignerUnifiedWithContractor = rows.some((row) =>
    row.requiredSigners.some(
      (signer) =>
        signer.role === 'insured' &&
        signer.unifiedWithRole === 'contractor' &&
        !signer.missingSigner &&
        signer.personKey,
    ),
  )

  const roles = [
    ...(!insuredSignerUnifiedWithContractor
      ? [{ role: 'insured', label: '피보험자', name: commonData.insured.name }]
      : []),
    ...(commonData.contractorMode === 'different'
      ? [
          {
            role: 'contractor',
            label: unifiedContractorGuardian ? '계약자·법정대리인' : '계약자',
            name: commonData.contractor.name,
          },
        ]
      : []),
    ...(commonData.beneficiaryMode === 'custom'
      ? [{ role: 'beneficiary', label: '수익자', name: commonData.beneficiary.name }]
      : []),
    ...(resolveEffectiveGuardianMode(commonData) === 'custom' && commonData.guardian?.name?.trim()
      ? [{ role: 'guardian', label: '법정대리인', name: commonData.guardian.name }]
      : []),
  ]
  const primaryRoles = new Set(roles.map((item) => item.role))

  const groups = new Map<string, ClaimSignaturePersonRow>()
  for (const row of rows) {
    if (!row.documentsReady || !row.documentRevision) continue
    const company =
      caseRecord.requests?.find((request) => request.id === row.requestId)?.companyName ?? '보험회사'
    const baseTarget = (signer: (typeof row.requiredSigners)[number]): ConsentTarget => ({
      id: row.requestId,
      company,
      revision: row.documentRevision,
      state: signer.state,
    })

    for (const signer of row.requiredSigners) {
      if (signer.unifiedWithRole === 'contractor') continue
      if (!signer.personKey || !signer.personName || signer.missingSigner) continue
      if (
        ['insured', 'contractor', 'beneficiary'].includes(signer.role) &&
        !roles.some((item) => item.role === signer.role)
      ) {
        continue
      }
      const person = groups.get(signer.personKey) ?? {
        key: signer.personKey,
        role: signer.role,
        label: signer.label,
        name: signer.personName,
        targets: [],
      }
      pushTarget(person, baseTarget(signer))
      groups.set(person.key, person)
    }

    for (const signer of row.requiredSigners) {
      if (signer.unifiedWithRole !== 'contractor') continue
      if (!signer.personKey || !signer.personName || signer.missingSigner) continue
      const contractorSigner = row.requiredSigners.find(
        (item) => item.role === 'contractor' && item.personKey && item.personName && !item.missingSigner,
      )
      const attachKey = contractorSigner?.personKey
      if (!attachKey) continue
      const person = groups.get(attachKey)
      if (!person) continue
      pushTarget(person, baseTarget(signer))
    }
  }

  return [
    ...roles.flatMap((role) => {
      const livePerson = personSlice(commonData, role.role)
      const savedPerson = personSlice(savedCommonData, role.role)
      const samePerson =
        (livePerson?.name ?? '') === (savedPerson?.name ?? '') &&
        (livePerson?.ssn ?? '') === (savedPerson?.ssn ?? '') &&
        (livePerson?.phone ?? '') === (savedPerson?.phone ?? '')
      const matches = samePerson ? [...groups.values()].filter((item) => item.role === role.role) : []
      return matches.length
        ? matches
        : [
            {
              ...role,
              key: JSON.stringify([role.role, livePerson?.name ?? role.name, livePerson?.ssn ?? '', livePerson?.phone ?? '']),
              targets: [] as ConsentTarget[],
            },
          ]
    }),
    ...[...groups.values()].filter((person) => !primaryRoles.has(person.role)),
  ]
}