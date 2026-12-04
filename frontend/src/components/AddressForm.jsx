import { useId } from "react";

const INPUT_CLASS =
  "mt-1 block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

const ADDRESS_FIELDS = [
  {
    name: "contact_name",
    label: "Contact Name",
    type: "text",
    autoComplete: "name",
    maxLength: 120,
    required: true,
    placeholder: "Alice Smith",
  },
  {
    name: "phone",
    label: "Phone",
    type: "tel",
    autoComplete: "tel",
    maxLength: 40,
    required: true,
    placeholder: "+1-555-0199",
  },
  {
    name: "email",
    label: "Email",
    type: "email",
    autoComplete: "email",
    maxLength: 255,
    required: false,
    placeholder: "recipient@example.com",
  },
  {
    name: "label",
    label: "Address Label",
    type: "text",
    autoComplete: "organization",
    maxLength: 120,
    required: false,
    placeholder: "e.g. Seattle Warehouse",
  },
  {
    name: "address_line1",
    label: "Address Line 1",
    type: "text",
    autoComplete: "address-line1",
    maxLength: 255,
    required: true,
    fullWidth: true,
    placeholder: "450 Pine St",
  },
  {
    name: "address_line2",
    label: "Address Line 2",
    type: "text",
    autoComplete: "address-line2",
    maxLength: 255,
    required: false,
    fullWidth: true,
    placeholder: "Suite, floor, or dock (optional)",
  },
  {
    name: "city",
    label: "City",
    type: "text",
    autoComplete: "address-level2",
    maxLength: 100,
    required: true,
    placeholder: "Seattle",
  },
  {
    name: "state",
    label: "State",
    type: "text",
    autoComplete: "address-level1",
    maxLength: 100,
    required: true,
    placeholder: "WA",
  },
  {
    name: "postal_code",
    label: "Postal Code",
    type: "text",
    autoComplete: "postal-code",
    maxLength: 30,
    required: true,
    placeholder: "98101",
  },
  {
    name: "country",
    label: "Country",
    type: "text",
    autoComplete: "country",
    maxLength: 2,
    required: true,
    placeholder: "US",
    uppercase: true,
  },
];

export function AddressForm({ value = {}, onChange, errors = {}, disabled = false }) {
  const idPrefix = useId();

  const handleFieldChange = (field, rawValue) => {
    const nextValue = field.uppercase ? rawValue.toUpperCase() : rawValue;
    onChange?.({
      ...value,
      [field.name]: nextValue,
    });
  };

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {ADDRESS_FIELDS.map((field) => {
        const inputId = `${idPrefix}-${field.name}`;
        const errorMessage = errors[field.name];
        const errorId = `${inputId}-error`;
        const borderClass = errorMessage
          ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
          : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/20";

        return (
          <div key={field.name} className={field.fullWidth ? "sm:col-span-2" : undefined}>
            <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
              {field.label}
              {field.required && (
                <span className="ml-0.5 text-rose-600" aria-hidden="true">
                  *
                </span>
              )}
            </label>
            <input
              id={inputId}
              name={field.name}
              type={field.type}
              autoComplete={field.autoComplete}
              maxLength={field.maxLength}
              required={field.required}
              disabled={disabled}
              placeholder={field.placeholder}
              value={value[field.name] ?? ""}
              onChange={(event) => handleFieldChange(field, event.target.value)}
              aria-invalid={errorMessage ? "true" : undefined}
              aria-describedby={errorMessage ? errorId : undefined}
              className={`${INPUT_CLASS} ${borderClass}`}
            />
            {errorMessage && (
              <p id={errorId} className="mt-1 text-xs text-rose-600">
                {errorMessage}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default AddressForm;
