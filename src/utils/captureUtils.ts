import html2canvas from 'html2canvas';
import { ensureFontLoaded, waitForFont } from './exportUtils';

// Ортақ PNG экспорт көмекшісі (100 күн картасы мен паспорты үшін).
// html2canvas CSS `background-clip:text` пен `filter: blur()` қолдамайды,
// сондықтан клонда градиент мәтін тұтас алтынға ауысады (onclone).

export const GOLD_SOLID = '#F0C75E';

// Экспорт алдында қаріптердің шынымен дайын болуын күтеді — әйтпесе
// бірінші сақтауда Cormorant/Caveat орнына жүйелік қаріп түсіп қалады.
export async function loadExportFonts(): Promise<void> {
  ensureFontLoaded(); // Caveat + Nunito (exportUtils-тегі тәсіл)
  await waitForFont();
  try {
    const fonts = (document as unknown as { fonts?: { load: (f: string) => Promise<unknown> } }).fonts;
    if (fonts) {
      await Promise.all([
        fonts.load('500 40px "Cormorant Garamond"'),
        fonts.load('600 40px "Cormorant Garamond"'),
        fonts.load('italic 400 24px "Cormorant Garamond"'),
        fonts.load('700 12px Manrope'),
        fonts.load('500 20px Caveat'),
      ]);
    }
  } catch {
    // қаріп жүктелмесе де экспорт тоқтамайды
  }
}

export async function captureNodeToPng(
  node: HTMLElement,
  options: { backgroundColor: string; scale?: number }
): Promise<string> {
  await loadExportFonts();
  const canvas = await html2canvas(node, {
    backgroundColor: options.backgroundColor,
    scale: options.scale ?? 2,
    useCORS: true,
    logging: false,
    onclone: (doc) => {
      doc.querySelectorAll<HTMLElement>('[data-gold-text]').forEach((el) => {
        el.style.background = 'none';
        el.style.backgroundImage = 'none';
        el.style.color = GOLD_SOLID;
        el.style.setProperty('-webkit-text-fill-color', GOLD_SOLID);
      });
    },
  });
  return canvas.toDataURL('image/png');
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
