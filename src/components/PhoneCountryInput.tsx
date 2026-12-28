import { Input, Select } from "antd";
import ReactCountryFlag from "react-country-flag";
import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { COUNTRY_CODES } from "../constants/countryCodes";

type PhoneCountryInputProps = {
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  style?: CSSProperties;
  compact?: boolean;
};

const DEFAULT_CODE = COUNTRY_CODES[0]?.code || "+591";

const parsePhoneValue = (value?: string) => {
  const raw = String(value || "").trim().replace(/\s+/g, "");
  if (!raw) {
    return { code: DEFAULT_CODE, number: "" };
  }

  for (const item of COUNTRY_CODES) {
    const canonical = String(item.code || "").trim();
    const withoutPlus = canonical.startsWith("+") ? canonical.slice(1) : canonical;
    if (canonical && raw.startsWith(canonical)) {
      return { code: canonical, number: raw.slice(canonical.length).replace(/\D/g, "") };
    }
    if (withoutPlus && raw.startsWith(withoutPlus)) {
      return { code: canonical || DEFAULT_CODE, number: raw.slice(withoutPlus.length).replace(/\D/g, "") };
    }
  }

  return { code: DEFAULT_CODE, number: raw.replace(/\D/g, "") };
};

const PhoneCountryInput = ({ value, onChange, placeholder = "Celular", disabled, style, compact = false }: PhoneCountryInputProps) => {
  const parsed = useMemo(() => parsePhoneValue(value), [value]);
  const [emptyCode, setEmptyCode] = useState(DEFAULT_CODE);

  useEffect(() => {
    if (value) setEmptyCode(parsed.code);
  }, [value, parsed.code]);

  const handleCodeChange = (nextCode: string) => {
    const safeCode = String(nextCode || DEFAULT_CODE).trim() || DEFAULT_CODE;
    setEmptyCode(safeCode);
    onChange?.(parsed.number ? `${safeCode}${parsed.number}` : "");
  };

  const handleNumberChange = (nextNumber: string) => {
    const digits = String(nextNumber || "").replace(/\D/g, "");
    onChange?.(digits ? `${value ? parsed.code : emptyCode}${digits}` : "");
  };

  return (
    <div style={{ display: "flex", gap: compact ? 4 : 8, width: "100%", minWidth: 0, ...style }}>
      <Select
        value={value ? parsed.code : emptyCode}
        disabled={disabled}
        style={{ width: compact ? 42 : 110, flexShrink: 0 }}
        suffixIcon={compact ? null : undefined}
        options={COUNTRY_CODES.map((item) => ({
          value: item.code,
          label: (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <ReactCountryFlag
                countryCode={item.flag}
                svg
                style={{ width: compact ? 23 : 18, height: compact ? 23 : 18 }}
                aria-label={item.name}
              />
              {!compact && item.code}
            </span>
          ),
        }))}
        onChange={(nextCode) => handleCodeChange(String(nextCode || DEFAULT_CODE))}
      />
      <Input
        value={parsed.number}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => handleNumberChange(event.target.value)}
        onKeyDown={(event) => {
          if (
            !/[0-9]/.test(event.key) &&
            !["Backspace", "Tab", "ArrowLeft", "ArrowRight", "Delete", "Enter"].includes(event.key)
          ) {
            event.preventDefault();
          }
        }}
      />
    </div>
  );
};

export default PhoneCountryInput;
