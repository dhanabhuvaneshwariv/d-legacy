import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import { StudentAttendanceHistory } from '@/components/student-attendance-history';

// Attendance now opens as a tab of the student view screen; this route only wraps the same content.
export default function StudentAttendance() {
  const { studentId } = useLocalSearchParams<{ studentId: string }>();
  return (
    <ScrollView contentContainerStyle={{ paddingVertical: 16, paddingHorizontal: 16 }}>
      <StudentAttendanceHistory studentId={Number(studentId)} />
    </ScrollView>
  );
}
