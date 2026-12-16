"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import styles from "./RoomServiceQr.module.css";

export function RoomServiceQr({ roomId, roomNumber, qrToken, portal }: {
  roomId: string;
  roomNumber: string;
  qrToken: string | null;
  portal: "owner" | "manager";
}) {
  const router = useRouter();
  const [replacement, setReplacement] = useState<{ previous: string | null; token: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const token = replacement?.previous === qrToken ? replacement.token : qrToken;
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/room-service/${encodeURIComponent(token ?? roomId)}`;

  const [preview, setPreview] = useState<{ path: string; image: string } | null>(null);
  const [failedPath, setFailedPath] = useState("");
  const image = preview?.path === path ? preview.image : null;

  useEffect(() => {
    let current = true;
    QRCode.toDataURL(new URL(path, window.location.origin).href, {
      width: 768, margin: 4, errorCorrectionLevel: "M",
    }).then(image => {
      if (current) setPreview({ path, image });
    }).catch(() => {
      if (current) setFailedPath(path);
    });
    return () => { current = false; };
  }, [path]);

  function printQr() {
    if (!image) return;
    const printWindow = window.open("", "_blank", "popup,width=540,height=620");
    if (!printWindow) {
      setMessage("Allow pop-ups for this site, then select Print QR again.");
      return;
    }

    printWindow.opener = null;
    const printDocument = printWindow.document;
    const title = `Ajaleye Room ${roomNumber}`;
    printDocument.title = title;
    printDocument.body.style.cssText = "margin:12mm;text-align:center;background:white;color:black;font:16px Arial,sans-serif;";
    const heading = printDocument.createElement("h1");
    heading.textContent = title;
    const label = printDocument.createElement("p");
    label.textContent = "Scan to order room service";
    const qr = printDocument.createElement("img");
    qr.alt = `Room ${roomNumber} room service QR code`;
    qr.style.cssText = "width:60mm;height:60mm;image-rendering:pixelated;";
    qr.src = image;
    printDocument.body.append(heading, qr, label);
    void qr.decode().then(() => {
      printWindow.focus();
      printWindow.print();
    }).catch(() => {
      printWindow.close();
      setMessage("Couldn’t open the print preview. Download the QR or try printing again.");
    });
  }

  async function replaceQr() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/room-service-qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portal, roomId, currentToken: token }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) router.refresh();
        throw new Error(result.error);
      }
      setReplacement({ previous: qrToken, token: result.token });
      setConfirming(false);
      setMessage("New QR code ready. Download it and replace the printed code.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Couldn’t replace the QR code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <div className={styles.code}>
    <div className={styles.preview}>
      {image
        // eslint-disable-next-line @next/next/no-img-element -- the QR is generated as a local PNG data URL.
        ? <img src={image} alt={`Scan to open room ${roomNumber}’s guest menu`} width={176} height={176}/>
        : <span role="status">{failedPath === path ? "QR unavailable. Reload to try again." : "Loading QR…"}</span>}
    </div>
    <div className={styles.controls}>
      <div className={styles.actions}>
        {image && <a className={styles.download} href={image} download={`ajaleye-room-${roomNumber}-qr.png`}>Download QR</a>}
        <button type="button" onClick={printQr} disabled={!image} aria-label={`Print QR for room ${roomNumber}`}>Print QR</button>
        <a href={path} target="_blank" rel="noreferrer">Open guest menu</a>
        <button type="button" onClick={() => setConfirming(true)} disabled={busy || confirming} aria-label={`Replace QR for room ${roomNumber}`}>Replace QR</button>
      </div>
      {confirming && <div className={styles.confirm}>
        <p>The old code for room {roomNumber} will stop working immediately.</p>
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={() => void replaceQr()}>Confirm replacement</button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      </div>}
      {message && <p role="status">{message}</p>}
    </div>
  </div>;
}
