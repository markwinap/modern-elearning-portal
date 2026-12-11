"use client";

import { useEffect, useState } from "react";
import { App, ConfigProvider, theme } from "antd";

import { ThemeContext, type ThemePreference } from "./theme-context";

interface ThemeProviderProps {
  children: React.ReactNode;
  fontFamily?: string;
}

export function ThemeProvider({ children, fontFamily }: ThemeProviderProps) {
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [systemDark, setSystemDark] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(
      "theme-preference",
    ) as ThemePreference | null;
    if (
      saved &&
      (["system", "light", "dark"] as ThemePreference[]).includes(saved)
    ) {
      setPreferenceState(saved);
    }

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);

    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", handler);
    setMounted(true);

    return () => mq.removeEventListener("change", handler);
  }, []);

  const isDark =
    preference === "dark" || (preference === "system" && systemDark);

  useEffect(() => {
    if (!mounted) return;
    document.documentElement.setAttribute(
      "data-theme",
      isDark ? "dark" : "light",
    );
  }, [isDark, mounted]);

  function setPreference(pref: ThemePreference) {
    setPreferenceState(pref);
    localStorage.setItem("theme-preference", pref);
  }

  return (
    <ThemeContext.Provider value={{ preference, setPreference, isDark }}>
      <ConfigProvider
        theme={{
          token: {
            colorPrimary: "#4F46E5",
            colorLink: "#4F46E5",
            borderRadius: 8,
            fontFamily,
            // antd's default error red (#ff4d4f) only reaches 3.26:1 contrast
            // on white — below WCAG 2 AA 4.5:1 for button text and form
            // errors. Use the palette's red-7 in light mode; the default
            // already passes against dark backgrounds.
            ...(isDark
              ? {}
              : { colorError: "#CF1322", colorErrorText: "#CF1322" }),
            // Filled/outlined preset tags use palette step 7 as text on the
            // step-1 tinted background: gold measured 2.75:1 (#d48806 on
            // #fffbe6) and green 3.37:1 (#389e0d on #f6ffed) — both below AA.
            // Darken the two text steps in light mode (gold palette step 9,
            // green palette step 8). Override BOTH the flat (gold7) and legacy
            // dashed (gold-7) palette keys: antd emits both forms to the same
            // CSS variable (--ant-gold-7), and the dashed key is emitted last
            // (appended by the derivative's colorPalettes), so overriding only
            // the flat key is silently overwritten by the palette default.
            ...(isDark
              ? {}
              : {
                  gold7: "#874d00",
                  "gold-7": "#874d00",
                  green7: "#237804",
                  "green-7": "#237804",
                }),
            // Secondary/description text (colorTextDescription) defaults to
            // 45% alpha — 3.36:1 on white, below AA. 65% passes in both
            // modes.
            colorTextDescription: isDark
              ? "rgba(255, 255, 255, 0.65)"
              : "rgba(0, 0, 0, 0.65)",
          },
          algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
          hashed: false,
        }}
      >
        <App>{children}</App>
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}
