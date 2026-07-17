import { validationError } from '../errors/app-error.js';

export type EducationLevel = 'SD' | 'SMP' | 'SMA' | 'SMK';
export type Phase = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

const romanToNumber: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
  XI: 11,
  XII: 12,
  XIII: 13,
};

export const gradeToNumber = (grade: string | number) => {
  if (typeof grade === 'number') return grade;
  const clean = String(grade).trim().toUpperCase().split(/\s+/)[0];
  const asNumber = Number(clean);
  return Number.isFinite(asNumber) ? asNumber : romanToNumber[clean];
};

export const getPhaseForGrade = (educationLevel: EducationLevel, grade: string | number): Phase | null => {
  const value = gradeToNumber(grade);
  if (!value) return null;

  if (educationLevel === 'SD') {
    if ([1, 2].includes(value)) return 'A';
    if ([3, 4].includes(value)) return 'B';
    if ([5, 6].includes(value)) return 'C';
  }
  if (educationLevel === 'SMP' && value >= 7 && value <= 9) return 'D';
  if (['SMA', 'SMK'].includes(educationLevel)) {
    if (value === 10) return 'E';
    if (educationLevel === 'SMA' && [11, 12].includes(value)) return 'F';
    if (educationLevel === 'SMK' && value >= 11 && value <= 13) return 'F';
  }
  return null;
};

export const assertValidGradePhase = (
  educationLevel: EducationLevel,
  grade: string | number,
  phase: Phase,
) => {
  const expected = getPhaseForGrade(educationLevel, grade);
  if (!expected) {
    throw validationError(`Kelas ${grade} tidak tersedia untuk jenjang ${educationLevel}.`);
  }
  if (expected !== phase) {
    throw validationError(`Fase ${phase} tidak sesuai. ${educationLevel} kelas ${grade} harus fase ${expected}.`);
  }
};
