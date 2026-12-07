import { toBlob } from "html-to-image";

const EXPORT_ID = "certificate-ticket-export";

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForAssets(root: HTMLElement): Promise<void> {
    await document.fonts.ready;

    for (let attempt = 0; attempt < 25; attempt += 1) {
        const qrReady = Boolean(root.querySelector("[data-ticket-qr]"));
        const characterReady = root.getAttribute("data-export-character") !== "pending";
        if (qrReady && characterReady) break;
        await delay(100);
    }

    const images = Array.from(root.querySelectorAll("img"));
    await Promise.all(images.map(async (img) => {
        if (img.complete) {
            try { await img.decode(); } catch { /* ignore */ }
            return;
        }
        await new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            setTimeout(done, 2000);
        });
    }));

    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

/** Capture the ticket-only export canvas used by the share flow. */
export async function renderTicketImage(): Promise<Blob> {
    const root = document.getElementById(EXPORT_ID);
    if (!root) throw new Error("证书票面尚未准备完成");
    await waitForAssets(root);

    const originalStyle = root.getAttribute("style");
    root.style.left = "0";
    root.style.top = "0";
    root.style.zIndex = "-1";
    try {
        const blob = await toBlob(root, {
            pixelRatio: 2,
            cacheBust: true,
            backgroundColor: "#F4F1E8",
        });
        if (!blob) throw new Error("证书票面导出失败");
        return blob;
    } finally {
        if (originalStyle === null) root.removeAttribute("style");
        else root.setAttribute("style", originalStyle);
    }
}
