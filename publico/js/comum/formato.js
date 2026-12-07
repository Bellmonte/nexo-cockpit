// Formatos do português do Brasil (docs/design.md, seção 8).

// "2026-10-31" -> "31/10/2026". A data de corte é só data, sem fuso.
export function formatarData(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '-';
}
