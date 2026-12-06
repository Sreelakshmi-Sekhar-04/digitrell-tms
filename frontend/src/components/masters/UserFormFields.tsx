import { SelectField, TextField } from '@/components/ui/Field';
import { RadioCards, toRupeeInput } from '@/components/ui/Choice';
import { LANGUAGE_LABELS, ROLE_OPTIONS } from '@/constants/master.constants';
import { rupees } from '@/utils/format.utils';
import { roleLabel } from '@/utils/master.utils';
import type { UserForm } from '@/types/master.types';

interface Props {
  form: UserForm;
  errors: Record<string, string>;
  formError: string;
  set: (k: keyof UserForm, v: string) => void;
  isNew: boolean;
  /** True when the user being edited is the signed-in user, whose role is locked. */
  editingSelf: boolean;
  needsLimit: boolean;
  myLimit: number | null;
  me: { name: string; companyName: string } | null | undefined;
}

/** The invite and edit form for a team member. */
export function UserFormFields({ form, errors, formError, set, isNew, editingSelf, needsLimit, myLimit, me }: Props) {
  const roleText = form.role ? roleLabel(form.role).toLowerCase() : 'a member';
  return (
    <>
      {formError && (
        <p
          role="alert"
          className="rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]"
        >
          {formError}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField
          label="Name"
          required
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          error={errors.name}
        />
        <TextField
          label="Mobile"
          required
          inputMode="tel"
          value={form.phone}
          onChange={(e) => set('phone', e.target.value)}
          error={errors.phone}
          help="For calls about their shipments."
          placeholder="98765 43210"
        />
      </div>
      <TextField
        label="Email"
        required
        type="email"
        value={form.email}
        onChange={(e) => set('email', e.target.value)}
        error={errors.email}
        help="They sign in with this and get updates here."
        placeholder="name@company.com"
      />
      <RadioCards
        label="Role"
        required
        options={ROLE_OPTIONS.map((r) => ({
          value: r.value,
          label: r.label,
          help: r.help,
          disabled: editingSelf && r.value !== 'LOGISTICS_HEAD',
        }))}
        value={form.role}
        onChange={(v) => set('role', v)}
        error={errors.role}
      />
      {needsLimit && (
        <div className="rounded-xl bg-brand-soft p-3.5">
          <TextField
            label="Can approve up to (₹ per decision)"
            required
            inputMode="numeric"
            value={form.approvalLimit}
            onChange={(e) => set('approvalLimit', toRupeeInput(e.target.value))}
            error={errors.approvalLimit}
            help={myLimit ? `Above this, it goes to you (${rupees(myLimit)}).` : undefined}
            placeholder="e.g. 75,000"
          />
        </div>
      )}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <SelectField label="Message language" value={form.language} onChange={(e) => set('language', e.target.value)}>
          {Object.entries(LANGUAGE_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </SelectField>
      </div>
      {isNew && (
        <div className="rounded-xl border border-dashed border-line-strong px-3.5 py-3 text-[13px] leading-relaxed">
          <strong>Preview of the invite</strong>
          <br />
          <span className="text-ink-muted">
            {me?.name} added you to {me?.companyName} on DigitRell as {roleText}
            {needsLimit && form.approvalLimit ? ` (up to ₹${form.approvalLimit})` : ''}. Open the link to set your
            password.
          </span>
        </div>
      )}
    </>
  );
}
