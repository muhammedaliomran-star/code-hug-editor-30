import { useEffect } from "react";
import { useShopSettings } from "@/lib/store";

/** يحوّل أي أرقام لاتينية (0-9) داخل نص إلى أرقام عربية (٠-٩). */
export function toArabicDigits(input: unknown): string {
  return String(input ?? "").replace(/[0-9]/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)]);
}

/** يحوّل الأرقام العربية إلى لاتينية. */
export function toLatinDigits(input: unknown): string {
  return String(input ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

export function ArabicNumerals() {
  const { settings } = useShopSettings();

  useEffect(() => {
    if (settings.numeralsFormat !== "arab") return;

    const shouldSkip = (node: Text) => {
      const parent = node.parentElement;
      return !parent || Boolean(parent.closest("input, textarea, select, script, style, [contenteditable='true'], [data-numerals-skip]"));
    };

    const convertTextNode = (node: Text) => {
      if (shouldSkip(node) || !node.nodeValue || !/[0-9]/.test(node.nodeValue)) return;
      node.nodeValue = toArabicDigits(node.nodeValue);
    };

    const scan = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) convertTextNode(root as Text);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let current: Node | null;
      while ((current = walker.nextNode())) convertTextNode(current as Text);
    };

    scan(document.body);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "characterData") convertTextNode(mutation.target as Text);
        mutation.addedNodes.forEach(scan);
      }
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [settings.numeralsFormat]);

  return null;
}
