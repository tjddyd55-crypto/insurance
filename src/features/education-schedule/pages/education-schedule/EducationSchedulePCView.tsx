import { Button } from '../../../../components/ui/Button'
import { EducationScheduleCalendar, EducationScheduleDay } from '../../components/EducationScheduleCalendar'
import EducationScheduleAiDialog from '../../components/EducationScheduleAiDialog'
import EducationScheduleChatPanel from '../../components/EducationScheduleChatPanel'
import type { EducationScheduleViewProps } from '../EducationSchedulePage'
import EducationScheduleToolbar from './EducationScheduleToolbar'

export default function EducationSchedulePCView(props: EducationScheduleViewProps) {
  const { month, data, error, scope, selectedDate, canCreate, onDate, onSchedule, aiDialog, chatPanel, onRefresh } = props
  return (
    <main className="page education-schedule-page education-schedule-page--pc">
      <EducationScheduleToolbar {...props} />
      {error && <p role="alert">{error} {!data && <Button variant="secondary" size="sm" onClick={onRefresh}>다시 조회</Button>}</p>}
      {data && (!data.canSelectScope || data.selectedScope) ? (
        <>
          <EducationScheduleCalendar data={data} selectedDate={selectedDate} onDate={onDate} onSchedule={onSchedule} variant="pc" />
          {!canCreate && <EducationScheduleDay data={data} selectedDate={selectedDate} onSchedule={onSchedule} />}
        </>
      ) : !error && <p role="status">{data ? '일정을 볼 범위를 선택해 주세요.' : '교육일정을 불러오는 중입니다…'}</p>}
      {chatPanel && <EducationScheduleChatPanel {...chatPanel} scope={scope} anchorMonth={month} variant="pc" />}
      {aiDialog && <EducationScheduleAiDialog {...aiDialog} scope={scope} anchorMonth={month} variant="pc" />}
    </main>
  )
}
