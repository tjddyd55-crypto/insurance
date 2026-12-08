import { useState, type ReactNode } from 'react'
import FormButton from '../../../../components/form/FormButton'
import FormInput from '../../../../components/form/FormInput'
import { useConfirmDialog } from '../../../../components/dialog'
import type { SmsBulkRecipientState } from '../../hooks/useSmsBulkRecipientState'
import { formatGroupLastSentAt } from '../../utils/smsRecipientEligibility'
import { isAiGroupMemberEditingLocked } from '../../utils/smsAiRecurringTargetGroups'
import { isLegacyAiRecipientGroup } from '../../utils/smsLegacyAiGroupNotice'
import { stashAiGroupRecreatePrefillName } from '../../utils/smsAiGroupRecreatePrefill'
import SmsLegacyAiGroupNotice from './SmsLegacyAiGroupNotice'
import SmsBulkPersonRow from './SmsBulkPersonRow'
import SmsBulkGroupMemberSearch from './SmsBulkGroupMemberSearch'
type SmsBulkGroupsPanelProps = {
  bulkState: SmsBulkRecipientState
  disabled?: boolean
  layout: 'pc' | 'mobile'
  onManagementChange?: (managing: boolean) => void
  onLoaded?: () => void
  bottomSlot?: ReactNode
}

export default function SmsBulkGroupsPanel({
  bulkState,
  disabled,
  layout,
  onLoaded,
  onManagementChange,
  bottomSlot,
}: SmsBulkGroupsPanelProps) {
  const [managing, setManaging] = useState(false)
  const [loadingCart, setLoadingCart] = useState(false)
  const { confirm, confirmDialog } = useConfirmDialog()
  const {
    filteredGroups,
    selectedGroupId,
    selectedGroup,
    groupMembers,
    groupSearchQuery,
    setGroupSearchQuery,
    groupActionBusy,
    selectedCartIds,
    selectedGroupMemberIds,
    selectGroup,
    appendGroupToCart,
    replaceCartWithGroup,
    setNewGroupModalOpen,
    setGroupEditModalOpen,
    appendCartToGroup,
    removeGroup,
    copyGroupToDraft,
    toggleGroupMemberSelection,
    selectAllGroupMembers,
    clearGroupMemberSelection,
    removeSelectedGroupMembers,
  } = bulkState

  const loadGroup = async (groupId: number, replace: boolean) => {
    if (replace && bulkState.summary.total > 0) {
      const ok = await confirm({
        title: '발송 대상 교체',
        message:
          '현재 발송 대상을 그룹 구성원으로 교체하시겠습니까? 저장된 그룹은 변경되지 않습니다.',
        confirmLabel: '교체',
      })
      if (!ok) return
    }
    setLoadingCart(true)
    try {
      if (replace) {
        if (!(await replaceCartWithGroup(groupId))) return
      } else await appendGroupToCart(groupId)
      if (onLoaded) {
        bulkState.setActionNotice('발송 대상을 불러왔습니다.')
        onLoaded()
      }
    } catch (error) {
      bulkState.setActionNotice(
        error instanceof Error ? error.message : '그룹 불러오기에 실패했습니다.',
      )
    } finally {
      setLoadingCart(false)
    }
  }

  const busy = disabled || groupActionBusy || loadingCart
  const checkedCartCount = selectedCartIds.size
  const aiMemberLocked = isAiGroupMemberEditingLocked(selectedGroup)

  const handleDeleteGroup = async () => {
    if (selectedGroupId == null) {
      return
    }
    const ok = await confirm({
      title: '그룹 삭제',
      message:
        '문자 그룹을 삭제하시겠습니까?\n삭제하면 이 그룹을 문자 발송 대상으로 선택할 수 없습니다.',
      confirmLabel: '삭제',
      cancelLabel: '취소',
      tone: 'danger',
    })
    if (ok) {
      await removeGroup(selectedGroupId)
    }
  }

  const handleRemoveSelectedMembers = async () => {
    if (selectedGroupId == null || selectedGroupMemberIds.size === 0) {
      return
    }
    const ok = await confirm({
      title: '구성원 제외',
      message:
        '선택한 고객을 이 그룹에서 제외하시겠습니까?\n그룹에서만 제외되며 고객 정보는 삭제되지 않습니다.',
      confirmLabel: '제외',
      cancelLabel: '취소',
    })
    if (ok) {
      await removeSelectedGroupMembers(selectedGroupId)
    }
  }

  const handleCopyGroup = async () => {
    if (selectedGroupId == null) {
      return
    }
    await copyGroupToDraft(selectedGroupId)
  }

  return (
    <div className={`sms-bulk-groups sms-bulk-groups--${layout}`}>
      <div className="sms-bulk-groups__header">
        <h2 className="sms-bulk-panel__title">{managing ? '그룹 관리' : '저장된 그룹'}</h2>
        {managing ? <FormButton htmlType="button" disabled={busy} onClick={() => setNewGroupModalOpen(true)}>새 그룹</FormButton> : null}
        <FormButton htmlType="button" variant="secondary" disabled={loadingCart} onClick={() => { setManaging(!managing); onManagementChange?.(!managing) }}>{managing ? '불러오기로 돌아가기' : '그룹 관리'}</FormButton>
      </div>

      <label className="sms-bulk-groups__search">
        <span className="sr-only">그룹명 검색</span>
        <FormInput
          value={groupSearchQuery}
          disabled={busy}
          placeholder="그룹명 검색"
          onChange={(e) => setGroupSearchQuery(e.target.value)}
        />
      </label>

      <div className={`sms-bulk-groups__list sms-bulk-groups__list--${layout}`}>
        {filteredGroups.length === 0 ? (
          <p className="sms-module__muted">저장된 그룹이 없습니다.</p>
        ) : (
          filteredGroups.map((group) => (
            <div
              key={group.id}
              onClick={(event) => {
                if (!disabled && !loadingCart && event.target === event.currentTarget) void selectGroup(group.id).catch((error) => {
                  bulkState.setActionNotice(error instanceof Error ? error.message : '구성원 불러오기에 실패했습니다.')
                })
              }}
              className={`sms-bulk-group-row sms-bulk-group-row--${layout}${
                selectedGroupId === group.id ? ' sms-bulk-group-row--active' : ''
              }`}
            >
              <button
                type="button"
                className="sms-bulk-group-row__content"
                disabled={disabled || loadingCart}
                aria-label={`${group.name} 선택`}
                onClick={() => void selectGroup(group.id).catch((error) => {
                  bulkState.setActionNotice(error instanceof Error ? error.message : '구성원 불러오기에 실패했습니다.')
                })}
              >
                <span className="sms-bulk-group-row__name">
                  {group.name}{' '}
                  <span className="sms-bulk-group-row__type">
                    {group.groupType === 'AI' ? 'AI' : '수동'}
                  </span>
                </span>
                <span className="sms-bulk-group-row__count">{group.recipientCount}명</span>
                <span className="sms-bulk-group-row__last">
                  {formatGroupLastSentAt(group.lastSentAt)}
                </span>
              </button>

            </div>
          ))
        )}
      </div>

        {selectedGroup ? (
          <div className="sms-bulk-groups__detail">
            <div className="sms-bulk-groups__detail-head">
              <h3>{selectedGroup.name}</h3>
              {selectedGroup.description ? (
                <p className="sms-module__muted">{selectedGroup.description}</p>
              ) : null}
              <p>
                <span className="sms-bulk-group-row__type">
                  {selectedGroup.groupType === 'AI' ? 'AI' : '수동'}
                </span>{' '}
                {selectedGroup.recipientCount}명 · {formatGroupLastSentAt(selectedGroup.lastSentAt)}
              </p>
              {selectedGroup.groupType === 'AI' && selectedGroup.appliedConditions?.length ? (
                <ul className="sms-module__muted">
                  {selectedGroup.appliedConditions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
              {selectedGroup.groupType === 'AI' && !isLegacyAiRecipientGroup(selectedGroup) ? (
                <p className="sms-module__muted">
                  최신 조건 기준 {selectedGroup.recipientCount}명
                  {selectedGroup.membersRefreshedAt
                    ? ` (갱신 ${new Date(selectedGroup.membersRefreshedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })})`
                    : ''}
                </p>
              ) : null}
              {isLegacyAiRecipientGroup(selectedGroup) ? (
                <SmsLegacyAiGroupNotice
                  groupName={selectedGroup.name}
                  disabled={busy}
                  onRecreateConditions={() => {
                    stashAiGroupRecreatePrefillName(selectedGroup.name)
                    bulkState.setActionNotice(
                      '하단 AI 그룹 만들기에서 조건을 입력해 새 동적 그룹을 저장하세요.',
                    )
                  }}
                />
              ) : null}
            </div>

            {!managing ? <div className="sms-bulk-group-row__load-actions">
              <FormButton htmlType="button" disabled={busy} onClick={() => void loadGroup(selectedGroup.id, false)}>추가로 불러오기</FormButton>
              <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => void loadGroup(selectedGroup.id, true)}>교체해서 불러오기</FormButton>
            </div> : aiMemberLocked ? (
              <p className="sms-module__muted">
                저장된 AI 조건 그룹은 구성원을 직접 추가·제외할 수 없습니다. 조건에 따라 자동 갱신됩니다.
              </p>
            ) : (
            <>
            <div
              className={`sms-bulk-groups__detail-actions sms-bulk-groups__detail-actions--${layout}`}
            >
              <FormButton
                htmlType="button"
                disabled={busy || checkedCartCount === 0}
                onClick={() => void appendCartToGroup(selectedGroup.id)}
              >
                현재 발송 대상에서 추가
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy || selectedGroupMemberIds.size === 0}
                onClick={() => void handleRemoveSelectedMembers()}
              >
                구성원 선택 제외
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setGroupEditModalOpen(true)}
              >
                그룹명 수정
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void handleCopyGroup()}
              >
                복사
              </FormButton>
              <FormButton
                htmlType="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void handleDeleteGroup()}
              >
                삭제
              </FormButton>
            </div>

            <SmsBulkGroupMemberSearch key={selectedGroup.id} bulkState={bulkState} groupId={selectedGroup.id} disabled={Boolean(busy)} layout={layout} />

            <div className="sms-bulk-groups__members">
              <div className="sms-bulk-groups__members-head">
                <h4>그룹 구성원</h4>
                <div className="sms-bulk-groups__members-toolbar">
                  <FormButton
                    htmlType="button"
                    variant="secondary"
                    disabled={busy || groupMembers.length === 0}
                    onClick={selectAllGroupMembers}
                  >
                    전체 선택
                  </FormButton>
                  <FormButton
                    htmlType="button"
                    variant="secondary"
                    disabled={busy || selectedGroupMemberIds.size === 0}
                    onClick={clearGroupMemberSelection}
                  >
                    선택 해제
                  </FormButton>
                </div>
              </div>
              <div
                className={`sms-bulk-groups__members-list sms-bulk-person-list sms-bulk-groups__members-list--${layout}`}
              >
                {groupActionBusy ? (
                  <p className="sms-module__muted">구성원을 불러오는 중입니다.</p>
                ) : groupMembers.length === 0 ? (
                  <p className="sms-module__muted">이 그룹에 등록된 고객이 없습니다.</p>
                ) : (
                  groupMembers.map((row) => (
                    <SmsBulkPersonRow
                      key={row.customerId}
                      name={row.name}
                      gender={row.gender}
                      genderLabel={row.genderLabel}
                      birthDate={row.birthDate}
                      phoneDisplay={row.phoneDisplay}
                      checked={selectedGroupMemberIds.has(row.customerId)}
                      disabled={busy}
                      onCheckChange={() => toggleGroupMemberSelection(row.customerId)}
                    />
                  ))
                )}
              </div>
            </div>
            </>
            )}
          </div>
        ) : (
          <p className="sms-module__muted sms-bulk-groups__empty-detail">
            그룹을 선택하면 구성원과 관리 기능이 표시됩니다.
          </p>
        )}

      {bottomSlot ? <div className="sms-bulk-groups__bottom-slot">{bottomSlot}</div> : null}
      {confirmDialog}
    </div>
  )
}
