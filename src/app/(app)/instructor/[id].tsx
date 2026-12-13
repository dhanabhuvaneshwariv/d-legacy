import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

import { Button, Choices, ErrorText, Field, Muted, SectionHeader, Spinner } from '@/components/ui';
import { isValidIsoDate, normalizePhone, PHONE, shortDate, studioToday, WHOLE_NUMBER } from '@/lib/format';
import { INSTRUCTOR_COLUMNS, PAY_TYPE_CHOICES, payLabel, rateOn, type Instructor, type PayRate, type PayType } from '@/lib/instructors';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Onboarding a new instructor (id 'new') or editing one. Pay changes are added as a new rate from a date, so earlier
// months keep the rate that applied then.
export default function InstructorEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const studioId = useStudioId();
  // Becomes the real id after the first successful insert, so a retry never creates a duplicate.
  const [instructorId, setInstructorId] = useState<number | null>(id === 'new' ? null : Number(id));
  const [loading, setLoading] = useState(id !== 'new');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dob, setDob] = useState('');
  const [styles, setStyles] = useState('');
  const [joinedOn, setJoinedOn] = useState(studioToday());
  const [rates, setRates] = useState<PayRate[]>([]);
  const [payType, setPayType] = useState<PayType>('per_session');
  const [amount, setAmount] = useState('');
  const [payFrom, setPayFrom] = useState(studioToday());

  useEffect(() => {
    if (id === 'new') return;
    (async () => {
      const [i, r] = await Promise.all([
        supabase.from('instructors').select(INSTRUCTOR_COLUMNS).eq('id', Number(id)).single(),
        supabase.from('instructor_pay_rates').select('id, pay_type, amount_rupees, effective_from').eq('instructor_id', Number(id)).order('effective_from', { ascending: false }),
      ]);
      const failed = i.error ?? r.error;
      if (failed) return setError(failed.message);
      const row = i.data as Instructor;
      setName(row.full_name);
      setPhone(row.phone ?? '');
      setEmail(row.email ?? '');
      setDob(row.date_of_birth ?? '');
      setStyles(row.styles ?? '');
      setJoinedOn(row.joined_on ?? studioToday());
      const list = r.data as PayRate[];
      setRates(list);
      if (list[0]) setPayType(list[0].pay_type);
    })().finally(() => setLoading(false));
  }, [id]);

  const current = rateOn(rates, studioToday());

  function validate(): string | null {
    if (!name.trim()) return 'Enter the instructor’s name.';
    const p = normalizePhone(phone);
    if (!p) return 'Enter the instructor’s phone.';
    if (!PHONE.test(p)) return 'Phone: enter 10 digits, or +country code and number.';
    if (email.trim() && !EMAIL.test(email.trim())) return 'Enter a valid email, or leave it empty.';
    if (!isValidIsoDate(dob)) return 'Enter the date of birth as YYYY-MM-DD.';
    if (dob > studioToday()) return 'Date of birth cannot be in the future.';
    if (!isValidIsoDate(joinedOn)) return 'Enter the joining date as YYYY-MM-DD.';
    if (amount.trim()) {
      if (!WHOLE_NUMBER.test(amount.trim()) || Number(amount) < 1) return 'Pay must be whole rupees above 0, or left empty.';
      if (!isValidIsoDate(payFrom)) return 'Enter the date the pay starts from as YYYY-MM-DD.';
    }
    return null;
  }

  async function save() {
    const invalid = validate();
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    try {
      const fields = {
        full_name: name.trim(),
        phone: normalizePhone(phone),
        email: email.trim() || null,
        date_of_birth: dob,
        styles: styles.trim() || null,
        joined_on: joinedOn,
      };
      let iid = instructorId;
      if (iid === null) {
        const { data, error } = await supabase.from('instructors').insert({ studio_id: studioId, ...fields }).select('id').single();
        if (error) throw error;
        iid = data.id as number;
        setInstructorId(iid);
      } else {
        const { error } = await supabase.from('instructors').update(fields).eq('id', iid);
        if (error) throw error;
      }
      if (amount.trim()) {
        const { error } = await supabase
          .from('instructor_pay_rates')
          .upsert(
            { studio_id: studioId, instructor_id: iid, pay_type: payType, amount_rupees: Number(amount), effective_from: payFrom },
            { onConflict: 'instructor_id,effective_from' },
          );
        if (error) throw error;
      }
      router.back();
    } catch (e) {
      setError((e as { message: string }).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: instructorId === null ? 'New instructor' : 'Edit instructor' }} />

      <Field label="Name" value={name} onChangeText={setName} placeholder="Full name" />
      <Field label="Phone" value={phone} onChangeText={setPhone} placeholder="10 digits, or +country code" keyboardType="phone-pad" />
      <Field label="Email" value={email} onChangeText={setEmail} placeholder="Optional" keyboardType="email-address" autoCapitalize="none" />
      <Field label="Date of birth" value={dob} onChangeText={setDob} placeholder="YYYY-MM-DD" />
      <Field label="Styles they teach" value={styles} onChangeText={setStyles} placeholder="Optional, e.g. Bollywood, Hip-hop" />
      <Field label="Joining date" value={joinedOn} onChangeText={setJoinedOn} placeholder="YYYY-MM-DD" />

      <SectionHeader>Pay</SectionHeader>
      {current ? (
        <Muted>
          Now: {payLabel(current.pay_type, current.amount_rupees)} (from {shortDate(current.effective_from)})
        </Muted>
      ) : (
        <Muted>No pay rate yet. Optional; the monthly report needs it to work out what is due.</Muted>
      )}
      {rates.length > 1 && (
        <Muted>Earlier: {rates.filter((r) => r !== current).map((r) => `${payLabel(r.pay_type, r.amount_rupees)} from ${shortDate(r.effective_from)}`).join(' · ')}</Muted>
      )}
      <Choices options={PAY_TYPE_CHOICES} value={payType} onChange={setPayType} />
      <Field
        label={current ? 'New pay (₹)' : 'Pay (₹)'}
        value={amount}
        onChangeText={setAmount}
        placeholder={current ? 'Leave empty to keep the current pay' : 'Optional'}
        keyboardType="number-pad"
      />
      {!!amount.trim() && <Field label="Pay starts from" value={payFrom} onChangeText={setPayFrom} placeholder="YYYY-MM-DD" />}

      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Save" onPress={save} busy={busy} />
    </ScrollView>
  );
}
