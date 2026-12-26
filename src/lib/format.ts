export function number(value: number, decimals = 0): string {
  return value.toLocaleString('vi-VN', {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false,
  });
}

export function clockTime(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}'${String(whole % 60).padStart(2, '0')}''`;
}

export function spokenTime(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)} phút ${whole % 60} giây`;
}

export function percent(level: number): string {
  const value = level * 100;
  return `${number(value, value > 0 && value < 9.95 ? 1 : 0)}%`;
}
