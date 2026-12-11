import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { useConfirmDialog } from '../../../../components/dialog'
import FormButton from '../../../../components/form/FormButton'
import { AddItemSheet } from '../AddItemSheet'
import { AmountEditSheet } from '../AmountEditSheet'
import { CoverageSimulatorMobileItemForm } from '../CoverageSimulatorMobileItemForm'
import { CoverageSimulatorLayout } from '../CoverageSimulatorLayout'
import { CoverageSimulatorToastProvider, useCoverageSimulatorToast } from '../CoverageSimulatorToast'
import { CoverageShareDialog } from '../CoverageShareDialog'
import { MobilePreviewEditorHeader } from '../MobilePreviewEditorHeader'
import { useCoverageShareFlow } from '../../hooks/useCoverageShareFlow'
import { MobilePreviewStickyDock } from '../MobilePreviewStickyDock'
import { SaveConsultationTitleDialog } from '../SaveConsultationTitleDialog'
import { diseaseTypeTitle } from '../../domain/diseaseTypeLabels'
import { useCoverageSimulatorScope } from '../../CoverageSimulatorScope'
import { useCoverageThreePaneEditorNavigation } from '../../context/CoverageThreePaneEditorNavigation'
import { buildCoverageTimelineViewModel } from '../../domain/buildCoverageTimelineViewModel'
import { CoverageScenarioAlternativeView } from '../alternative-view/CoverageScenarioAlternativeView'
import { CoverageScenarioViewModeSwitcher } from '../alternative-view/CoverageScenarioViewModeSwitcher'
import { useCoverageScenarioViewMode } from '../../hooks/useCoverageScenarioViewMode'
import { CoverageScenarioTimeline, type InlineAmountEditTarget } from './CoverageScenarioTimeline'
import type { InlineAmountField } from './InlineAmountQuickEdit'
import { isTemplateEditorMode, type TimelineEditorController } from './TimelineEditorController'

type Props = {
  editor: TimelineEditorController
  variant: 'mobile' | 'pc'
}

const SCENARIO_BLURB: Record<string, string> = {
  cancer: '암 치료 과정에 따라 현재 보장과 제안 보장을 비교합니다.',
}

function CenterAxisCompareEditorBody({ editor, variant }: Props) {
  const location = useLocation()
  const { layoutMode, userKey, hideAlternativeViewSwitcher, simulatorOrigin } = useCoverageSimulatorScope()
  const { onBackFromEditor, hideEditorBack, openPdfInPane } =
    useCoverageThreePaneEditorNavigation()
  const { viewMode, setViewMode } = useCoverageScenarioViewMode({ userKey, layoutMode })
  const resolvedViewMode = hideAlternativeViewSwitcher ? 'default' : viewMode
  const { confirm, confirmDialog } = useConfirmDialog()
  const { showToast } = useCoverageSimulatorToast()
  // CRM·preview-mobile은 같은 최신 타임라인이다. preview-pc만 넓은 PC 툴바를 유지한다.
  const useLatestMobileEditor = variant === 'mobile'
  // 고객 workspace PC embed: 타임라인 chrome은 CRM mobile이지만 메뉴·폼은 PC(popover·시트)를 쓴다.
  const useCustomerPcChrome = simulatorOrigin === 'customer' && useLatestMobileEditor
  const resolvedItemMenuMode = useLatestMobileEditor && !useCustomerPcChrome ? 'action-sheet' : 'popover'
  // preview-pc 시트는 별 토글이 없다. CRM·모바일 미리보기는 같은 ☆/★ 카탈로그를 쓴다.
  const favoriteUserKey = layoutMode === 'preview-pc' ? null : userKey
  const useMobileExclusiveForm = variant === 'mobile' && !useCustomerPcChrome
  const [titleDialogOpen, setTitleDialogOpen] = useState(false)
  const [titleValidationError, setTitleValidationError] = useState<string | null>(null)
  const [inlineAmountEdit, setInlineAmountEdit] = useState<InlineAmountEditTarget>(null)
  const [inlineTitleItemId, setInlineTitleItemId] = useState<string | null>(null)

  const {
    scenario,
    totals,
    sortedItems,
    persist,
    formMode,
    closeForm,
    openAddForm,
    openEditForm,
    editingItem,
    basePath,
    navigate,
    resetToCancerDefaults,
    onSelectCoverage,
    onSelectTimeMarker,
    onSaveAmount,
    patchCoverageItem,
    moveItem,
    removeItem,
  } = editor

  const handleInlineAmountEditChange = useCallback(
    (target: InlineAmountEditTarget) => {
      if (target) {
        closeForm()
        setInlineTitleItemId(null)
      }
      setInlineAmountEdit(target)
    },
    [closeForm],
  )

  const handleInlineAmountCommit = useCallback(
    (itemId: string, field: InlineAmountField, amount: number | null) => {
      const patch = field === 'current' ? { currentAmount: amount } : { proposedAmount: amount }
      patchCoverageItem(itemId, patch)
    },
    [patchCoverageItem],
  )

  const handleInlineTitleEditChange = useCallback(
    (itemId: string | null) => {
      if (itemId) {
        closeForm()
        setInlineAmountEdit(null)
      }
      setInlineTitleItemId(itemId)
    },
    [closeForm],
  )

  const handleInlineTitleCommit = useCallback(
    (itemId: string, label: string) => {
      patchCoverageItem(itemId, { label })
    },
    [patchCoverageItem],
  )

  const openAddSheetForOrder = useCallback(
    (afterOrder: number) => {
      setInlineAmountEdit(null)
      setInlineTitleItemId(null)
      openAddForm(afterOrder)
    },
    [openAddForm],
  )

  const openFullAmountEdit = useCallback(
    (item: { id: string }) => {
      setInlineAmountEdit(null)
      setInlineTitleItemId(null)
      openEditForm(item.id)
    },
    [openEditForm],
  )

  const handleEditSheetDelete = useCallback(async () => {
    if (formMode?.type !== 'edit') return
    const ok = await confirm({
      title: '이 항목을 삭제할까요?',
      message: '삭제 후 되돌릴 수 없습니다.',
      confirmLabel: '삭제',
      cancelLabel: '취소',
      tone: 'danger',
    })
    if (!ok) return
    removeItem(formMode.itemId)
    closeForm()
  }, [closeForm, confirm, formMode, removeItem])

  useEffect(() => {
    if (!scenario || formMode?.type !== 'edit') return
    const exists = scenario.items.some((entry) => entry.id === formMode.itemId && entry.type === 'coverage')
    if (!exists) closeForm()
  }, [closeForm, formMode, scenario])

  const isTemplateEarly = isTemplateEditorMode(editor)
  const isSaving = !isTemplateEarly && editor.isSaving
  const isDirty = isTemplateEarly ? () => false : editor.isDirty
  const requestSaveConsultation = isTemplateEarly
    ? async () => ({ ok: false as const, toast: '상담 작성 화면에서 저장해 주세요.' })
    : editor.requestSaveConsultation
  const shareFlow = useCoverageShareFlow({
    scenario: isTemplateEarly ? null : scenario,
    isTemplate: isTemplateEarly,
    isDirty,
    requestSaveConsultation,
    showToast,
    confirm,
  })

  const viewModel = useMemo(() => {
    if (!scenario) return null
    return buildCoverageTimelineViewModel(scenario, { compactInsert: useLatestMobileEditor })
  }, [scenario, useLatestMobileEditor])

  if (!scenario) {
    return (
      <CoverageSimulatorLayout mobileTimelineChrome={useLatestMobileEditor}>
        <main className="coverage-simulator-content">시나리오를 준비하는 중…</main>
      </CoverageSimulatorLayout>
    )
  }

  const isTemplate = isTemplateEditorMode(editor)
  const blurb = isTemplate
    ? '템플릿 항목 순서, 시점, 기본 금액을 저장합니다. 상담 시작 시 복사본으로 사용됩니다.'
    : SCENARIO_BLURB[scenario.diseaseType] ?? scenario.description

  const backTo = isTemplate ? basePath : `${basePath}/${scenario.diseaseType}`

  const handleEditorBack = () => {
    if (onBackFromEditor) {
      onBackFromEditor()
      return
    }
    navigate(backTo)
  }

  const openPdfPreview = () => {
    if (openPdfInPane && scenario) {
      openPdfInPane(scenario.id)
      return
    }
    const returnTo =
      simulatorOrigin === 'customer' ? `${basePath}${location.search}` : undefined
    navigate(`${basePath}/scenarios/${scenario.id}/pdf`, {
      state: returnTo ? { returnTo } : undefined,
    })
  }

  const handleSave = async () => {
    const result = await requestSaveConsultation()
    if ('needsTitle' in result && result.needsTitle) {
      setTitleValidationError(result.validationError ?? null)
      setTitleDialogOpen(true)
      return
    }
    if (!result.ok && 'toast' in result) showToast(result.toast)
  }

  const handleTitleConfirm = async (title: string) => {
    const result = await requestSaveConsultation(title)
    if ('needsTitle' in result && result.needsTitle) {
      setTitleValidationError(result.validationError ?? '제목을 입력해 주세요.')
      return
    }
    setTitleDialogOpen(false)
    setTitleValidationError(null)
    if (!result.ok && 'toast' in result) showToast(result.toast)
  }

  const editorHeaderTitle = isTemplate ? scenario.title : diseaseTypeTitle(scenario.diseaseType)

  const requestRemoveCoverageItem = async (id: string) => {
    const ok = await confirm({
      title: '이 항목을 삭제할까요?',
      message: '삭제 후 되돌릴 수 없습니다.',
      confirmLabel: '삭제',
      cancelLabel: '취소',
      tone: 'danger',
    })
    if (ok) removeItem(id)
  }

  const requestRemoveTimeMarker = async (id: string) => {
    const ok = await confirm({
      title: '이 시간 구간을 삭제할까요?',
      message: '삭제 후 되돌릴 수 없습니다.',
      confirmLabel: '삭제',
      cancelLabel: '취소',
      tone: 'danger',
    })
    if (ok) removeItem(id)
  }

  const requestReset = async () => {
    const ok = await confirm(
      isTemplate
        ? {
            title: '템플릿 항목을 비울까요?',
            message: '현재 템플릿에 저장된 항목이 모두 제거됩니다.',
            confirmLabel: '비우기',
            cancelLabel: '취소',
            tone: 'danger',
          }
        : {
            title: '작성 내용을 초기화할까요?',
            message: '현재 입력한 보장 내용이 모두 기본 상태로 돌아갑니다.',
            confirmLabel: '초기화',
            cancelLabel: '취소',
            tone: 'danger',
          },
    )
    if (ok) resetToCancerDefaults()
  }

  if (useMobileExclusiveForm && formMode) {
    return (
      <CoverageSimulatorLayout
        shellClassName="coverage-simulator-shell--exclusive-form"
        mobileTimelineChrome={useLatestMobileEditor}
      >
        <CoverageSimulatorMobileItemForm
          formMode={formMode}
          favoriteUserKey={favoriteUserKey}
          editingItem={editingItem}
          onClose={closeForm}
          onSelectCoverage={onSelectCoverage}
          onSelectTimeMarker={onSelectTimeMarker}
          onSaveAmount={onSaveAmount}
          onDelete={handleEditSheetDelete}
        />
        {confirmDialog}
        {!isTemplate ? (
          <SaveConsultationTitleDialog
            open={titleDialogOpen}
            initialTitle={scenario.title}
            validationError={titleValidationError}
            saving={isSaving}
            onClose={() => {
              setTitleDialogOpen(false)
              setTitleValidationError(null)
            }}
            onConfirm={handleTitleConfirm}
          />
        ) : null}
      </CoverageSimulatorLayout>
    )
  }

  return (
    <CoverageSimulatorLayout mobileTimelineChrome={useLatestMobileEditor}>
      {useLatestMobileEditor ? (
        <MobilePreviewEditorHeader
          title={editorHeaderTitle}
          headerLeadingActions={
            hideAlternativeViewSwitcher ? null : (
              <CoverageScenarioViewModeSwitcher
                surface="header-select"
                viewMode={viewMode}
                onChange={setViewMode}
              />
            )
          }
          onBack={handleEditorBack}
          showBack={!hideEditorBack}
          onReset={requestReset}
          onSave={isTemplate ? () => persist(scenario) : handleSave}
          saving={!isTemplate && isSaving}
          onPdf={!isTemplate ? openPdfPreview : undefined}
          onShare={shareFlow.showShareButton ? () => void shareFlow.shareAndCopy() : undefined}
          onShareHistory={shareFlow.showShareButton ? () => void shareFlow.openShareDialog() : undefined}
          shareDisabled={shareFlow.sharing}
          showShare={shareFlow.showShareButton}
          showPdf={!isTemplate}
          resetLabel={isTemplate ? '비우기' : '초기화'}
        />
      ) : (
        <header className="cs-axis-header cs-axis-header--pc coverage-simulator-pc-toolbar">
          {hideEditorBack ? null : (
            <FormButton variant="action" className="coverage-simulator-icon-btn" onClick={handleEditorBack}>
              ← 시나리오 선택
            </FormButton>
          )}
          <div className="cs-axis-header__titles cs-axis-header__titles--pc">
            <div className="cs-axis-header__product">{isTemplate ? '템플릿 편집' : '보장 시뮬레이션'}</div>
            <h1 className="coverage-simulator-pc-toolbar__title">{scenario.title}</h1>
          </div>
          <div className="coverage-simulator-pc-toolbar__actions">
            {hideAlternativeViewSwitcher ? null : (
              <CoverageScenarioViewModeSwitcher viewMode={viewMode} onChange={setViewMode} />
            )}
            <FormButton variant="secondary" className="coverage-simulator-secondary-btn" onClick={resetToCancerDefaults}>
              초기화
            </FormButton>
            <FormButton
              variant="secondary"
              className="coverage-simulator-secondary-btn"
              onClick={isTemplate ? () => persist(scenario) : handleSave}
            >
              {isSaving ? '저장 중…' : '저장'}
            </FormButton>
            {!isTemplate && shareFlow.showShareButton ? (
              <>
                <FormButton
                  variant="secondary"
                  className="coverage-simulator-secondary-btn"
                  disabled={shareFlow.sharing}
                  onClick={() => void shareFlow.shareAndCopy()}
                >
                  {shareFlow.sharing ? '공유 중…' : '공유'}
                </FormButton>
                <FormButton
                  variant="secondary"
                  className="coverage-simulator-secondary-btn"
                  onClick={() => void shareFlow.openShareDialog()}
                  aria-label="공유 이력"
                >
                  이력
                </FormButton>
              </>
            ) : null}
            {!isTemplate ? (
              <FormButton
                variant="primary"
                className="coverage-simulator-primary-btn"
                onClick={openPdfPreview}
              >
                PDF
              </FormButton>
            ) : null}
          </div>
        </header>
      )}

      <main
        className={[
          variant === 'pc' ? 'cs-axis-main cs-axis-main--pc' : 'cs-axis-main coverage-simulator-content',
          useLatestMobileEditor ? 'cs-axis-main--mobile-dock' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-testid="coverage-scenario-editor"
      >
        {!useLatestMobileEditor ? <p className="cs-axis-lead">{blurb}</p> : null}
        {viewModel && resolvedViewMode === 'default' ? (
          <CoverageScenarioTimeline
            mode="editable"
            viewModel={viewModel}
            variant={variant}
            showGrandTotal={!useLatestMobileEditor}
            compactInsert={useLatestMobileEditor}
            itemMenuMode={resolvedItemMenuMode}
            onEditItem={openFullAmountEdit}
            onMoveItem={moveItem}
            onRemoveItem={requestRemoveCoverageItem}
            onRemoveTimeMarker={requestRemoveTimeMarker}
            onAddAfter={openAddSheetForOrder}
            enableInlineAmountEdit
            inlineAmountEdit={inlineAmountEdit}
            onInlineAmountEditChange={handleInlineAmountEditChange}
            onInlineAmountCommit={handleInlineAmountCommit}
            enableInlineTitleEdit
            inlineTitleItemId={inlineTitleItemId}
            onInlineTitleEditChange={handleInlineTitleEditChange}
            onInlineTitleCommit={handleInlineTitleCommit}
          />
        ) : null}
        {viewModel && resolvedViewMode !== 'default' ? (
          <CoverageScenarioAlternativeView
            viewMode={resolvedViewMode}
            viewModel={viewModel}
            readOnly={false}
            items={sortedItems}
            itemMenuMode={resolvedItemMenuMode}
            showGrandTotal={!useLatestMobileEditor}
            onEditItem={openFullAmountEdit}
            onMoveItem={moveItem}
            onRemoveItem={requestRemoveCoverageItem}
            onRemoveTimeMarker={requestRemoveTimeMarker}
            onAddAfter={openAddSheetForOrder}
          />
        ) : null}
      </main>

      {useLatestMobileEditor ? (
        <MobilePreviewStickyDock currentTotal={totals.currentTotal} proposedTotal={totals.proposedTotal} />
      ) : null}

      {variant === 'pc' || !useMobileExclusiveForm ? (
        <>
          <AddItemSheet
            open={formMode?.type === 'add'}
            onClose={closeForm}
            onSelectCoverage={onSelectCoverage}
            onSelectTimeMarker={onSelectTimeMarker}
            favoriteUserKey={favoriteUserKey}
          />
          <AmountEditSheet
            open={formMode?.type === 'edit'}
            item={editingItem}
            allItems={sortedItems}
            onClose={closeForm}
            onSave={onSaveAmount}
          />
        </>
      ) : null}
      {confirmDialog}
      {!isTemplate ? (
        <SaveConsultationTitleDialog
          open={titleDialogOpen}
          initialTitle={scenario.title}
          validationError={titleValidationError}
          saving={isSaving}
          onClose={() => {
            setTitleDialogOpen(false)
            setTitleValidationError(null)
          }}
          onConfirm={handleTitleConfirm}
        />
      ) : null}
      {!isTemplate ? (
        <CoverageShareDialog
          open={shareFlow.dialogOpen}
          phase={shareFlow.phase}
          loading={shareFlow.sharing}
          createError={shareFlow.createError}
          shareUrl={shareFlow.shareUrl}
          historyShares={shareFlow.shareHistory}
          historyLoading={shareFlow.shareHistoryLoading}
          historyError={shareFlow.shareHistoryError}
          onClose={shareFlow.closeDialog}
          onCreateShare={() => void shareFlow.createShare()}
          onCopyLink={() => void shareFlow.copyShareLink()}
          onNativeShare={() => void shareFlow.nativeShare()}
          onRetryHistory={shareFlow.reloadShareHistory}
          onCopyHistoryLink={(url) => void shareFlow.copyHistoryLink(url)}
          onRevokeShare={(shareId) => void shareFlow.revokeShare(shareId)}
          canNativeShare={shareFlow.canNativeShare}
        />
      ) : null}
    </CoverageSimulatorLayout>
  )
}

export function CenterAxisCompareEditor(props: Props) {
  return (
    <CoverageSimulatorToastProvider>
      <CenterAxisCompareEditorBody {...props} />
    </CoverageSimulatorToastProvider>
  )
}
