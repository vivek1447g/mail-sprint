import type { RecipientInput, UserProfile } from '../types';

export const TEMPLATE_VARIABLES = [
  { key: '{{name}}', label: 'Recruiter Name' },
  { key: '{{company}}', label: 'Company' },
  { key: '{{role}}', label: 'Role' },
  { key: '{{senderName}}', label: 'Your Name' },
  { key: '{{phone}}', label: 'Phone' },
  { key: '{{linkedin}}', label: 'LinkedIn' },
  { key: '{{github}}', label: 'GitHub' },
  { key: '{{portfolio}}', label: 'Portfolio' },
  { key: '{{customNote}}', label: 'Custom Note' },
];

export function renderPreview(
  text: string,
  recipient: Partial<RecipientInput> | undefined,
  profile: Partial<UserProfile> | undefined,
  roleOverride?: string
): string {
  if (!text) return '';

  const map: Record<string, string> = {
    name: recipient?.name?.trim() || 'Hiring Team',
    company: recipient?.company?.trim() || 'your team',
    role: recipient?.role?.trim() || roleOverride?.trim() || 'Software Developer',
    senderName: profile?.fullName?.trim() || 'Your Name',
    senderEmail: profile?.email?.trim() || '',
    phone: profile?.phone?.trim() || '',
    linkedin: profile?.linkedin?.trim() || '',
    github: profile?.github?.trim() || '',
    portfolio: profile?.portfolio?.trim() || '',
    experienceSummary: profile?.experienceSummary?.trim() || '',
    customNote: recipient?.customNote?.trim() || '',
  };

  return text
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => (key in map ? map[key] : ''))
    .replace(/^[•*-]\s*[A-Za-z ]+:\s*$/gm, '')
    .replace(/ at your team\b/g, ' with your team')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
