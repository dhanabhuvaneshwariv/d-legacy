import { View } from 'react-native';

import { Badge, Card, IconButton, Muted, Row, Title } from '@/components/ui';
import { dayLabel, shortDate, statusInfo, studioDateOf } from '@/lib/format';
import { archivedTrialNote, canBookAgain, hasUpcomingTrial, inFollowUp, isArchivedStage, TRIAL_STAGE, type TrialRow } from '@/lib/trials';

const ATTENDANCE = { present: 'Attended', absent: 'Did not attend' } as const;

type Props = {
  trial: TrialRow;
  // When the owner last confirmed sending a reminder about this trial.
  lastReminder: string | null;
  today: string;
  // Each action is shown only when given (left out when the person's role can't do it).
  onBook?: () => void;
  onCancel?: () => void;
  onConvert?: () => void;
  onRemind?: () => void;
};

export function TrialCard({ trial: t, lastReminder, today, onBook, onCancel, onConvert, onRemind }: Props) {
  const stage = TRIAL_STAGE[t.stage];
  const archived = isArchivedStage(t.stage);
  const attendance = t.attendance_status ? ATTENDANCE[t.attendance_status] : 'Not marked';
  const archivedTag = statusInfo('archived');
  const note = archivedTrialNote(t);

  return (
    <Card>
      <Row>
        <Title>{t.full_name}</Title>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {onBook && canBookAgain(t) && <IconButton icon="calendar-outline" label={`Book a trial for ${t.full_name}`} onPress={onBook} />}
          {onCancel && hasUpcomingTrial(t, today) && <IconButton icon="close-circle-outline" label={`Cancel trial for ${t.full_name}`} onPress={onCancel} />}
          {onRemind && inFollowUp(t) && <IconButton icon="logo-whatsapp" label={`Send WhatsApp reminder to ${t.full_name}`} onPress={onRemind} />}
          {onConvert && <IconButton icon="person-add-outline" label={`Convert ${t.full_name} to a student`} onPress={onConvert} />}
        </View>
      </Row>
      {t.phone && <Muted>{t.phone}</Muted>}
      {t.guardian_phone && <Muted>Primary guardian {t.guardian_name} · {t.guardian_phone}</Muted>}
      {t.guardian2_phone && <Muted>Secondary guardian {t.guardian2_name} · {t.guardian2_phone}</Muted>}
      <Row>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {archived && <Badge label={archivedTag.label} tone={archivedTag.tone} />}
          <Badge label={stage.label} tone={stage.tone} />
        </View>
        {t.trial_date && <Muted>{t.batch_name} · {dayLabel(t.trial_date)}</Muted>}
      </Row>
      {inFollowUp(t) && <Muted>{attendance} · Reminders until {shortDate(t.follow_up_ends_on)}</Muted>}
      {t.stage === 'cancelled' && <Muted>Cancelled {shortDate(t.cancelled_on)} · moves to Archived {shortDate(t.archived_on)}</Muted>}
      {note && <Muted>{t.trial_date ? `${attendance} · ` : ''}{note}</Muted>}
      {lastReminder && <Muted>Last reminder sent {shortDate(studioDateOf(lastReminder))}.</Muted>}
    </Card>
  );
}
