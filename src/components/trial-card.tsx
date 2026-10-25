import { View } from 'react-native';

import { Badge, Card, IconButton, Muted, Row, Title } from '@/components/ui';
import { dayLabel, shortDate, studioDateOf } from '@/lib/format';
import { hasUpcomingTrial, TRIAL_STAGE, type TrialRow } from '@/lib/trials';

const ATTENDANCE = { present: 'Attended', absent: 'Did not attend' } as const;

type Props = {
  trial: TrialRow;
  // When the owner last confirmed sending a reminder about this trial.
  lastReminder: string | null;
  today: string;
  onBook: () => void;
  onCancel: () => void;
  onConvert: () => void;
  onRemind: () => void;
};

export function TrialCard({ trial: t, lastReminder, today, onBook, onCancel, onConvert, onRemind }: Props) {
  const stage = TRIAL_STAGE[t.stage];
  const archived = t.stage === 'not_converted';
  const attendance = t.attendance_status ? ATTENDANCE[t.attendance_status] : 'Not marked';

  return (
    <Card>
      <Row>
        <Title>{t.full_name}</Title>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {t.stage === 'no_trial' && <IconButton icon="calendar-outline" label={`Book trial for ${t.full_name}`} onPress={onBook} />}
          {hasUpcomingTrial(t, today) && <IconButton icon="close-circle-outline" label={`Cancel trial for ${t.full_name}`} onPress={onCancel} />}
          {t.stage === 'follow_up' && <IconButton icon="logo-whatsapp" label={`Send WhatsApp reminder to ${t.full_name}`} onPress={onRemind} />}
          <IconButton
            icon={archived ? 'arrow-undo-outline' : 'person-add-outline'}
            label={archived ? `Restore ${t.full_name} as a student` : `Convert ${t.full_name} to a student`}
            onPress={onConvert}
          />
        </View>
      </Row>
      <Muted>{t.phone}</Muted>
      {t.guardian_phone && <Muted>Primary guardian {t.guardian_name} · {t.guardian_phone}</Muted>}
      {t.guardian2_phone && <Muted>Secondary guardian {t.guardian2_name} · {t.guardian2_phone}</Muted>}
      <Row>
        <Badge label={stage.label} tone={stage.tone} />
        {t.trial_date && <Muted>{t.batch_name} · {dayLabel(t.trial_date)}</Muted>}
      </Row>
      {t.stage === 'follow_up' && <Muted>{attendance} · Reminders until {shortDate(t.follow_up_ends_on)}</Muted>}
      {archived && <Muted>{attendance} · Follow-up ended {shortDate(t.follow_up_ends_on)}</Muted>}
      {lastReminder && <Muted>Last reminder sent {shortDate(studioDateOf(lastReminder))}.</Muted>}
    </Card>
  );
}
