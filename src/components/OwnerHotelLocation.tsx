"use client";

import { useEffect, useState, type FormEvent } from "react";
import styles from "./OwnerHotelLocation.module.css";

type Location = { latitude: number; longitude: number; locationAccuracyMetres: number | null };
const endpoint = "/api/owner/property-location";
const maxDeviceAccuracyMetres = 50;
const hotelMap = "https://www.google.com/maps/search/?api=1&query=" +
  encodeURIComponent("Aja-leye International Civic Centre and Hotel");

function Coordinates({ location }: { location: Location }) {
  const { latitude, longitude, locationAccuracyMetres } = location;
  const map = `https://www.google.com/maps/search/?api=1&query=${latitude}%2C${longitude}`;
  return <p className={styles.coordinates}>
    {latitude.toFixed(6)}, {longitude.toFixed(6)}
    {locationAccuracyMetres !== null && ` · ±${Math.ceil(locationAccuracyMetres)} m`}
    {" · "}<a href={map} target="_blank" rel="noreferrer">View on Google Maps</a>
  </p>;
}

export function OwnerHotelLocation() {
  const [saved, setSaved] = useState<Location | null>(null);
  const [candidate, setCandidate] = useState<Location | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted && data.latitude !== null) setSaved(data);
      } catch {
        if (!controller.signal.aborted) setMessage("Couldn’t load the saved hotel location. Reopen settings to try again.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  function capture() {
    setCandidate(null);
    setConfirmed(false);
    setMessage("");
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage("Open the secure Owner Portal on a phone with location services.");
      return;
    }
    setCapturing(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setCapturing(false);
      if (!Number.isFinite(coords.accuracy) || coords.accuracy > maxDeviceAccuracyMetres) {
        setMessage("This location estimate is too broad to save. Try again on a phone with precise location enabled, or enter a pin from Google Maps.");
        return;
      }
      setCandidate({
        latitude: coords.latitude,
        longitude: coords.longitude,
        locationAccuracyMetres: coords.accuracy,
      });
    }, (error) => {
      setMessage(error.code === error.PERMISSION_DENIED
        ? "Allow location access for the Owner Portal in your browser, then try again."
        : "Couldn’t get your location. Step outside, check location services, and try again.");
      setCapturing(false);
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }

  async function save() {
    if (!candidate || !confirmed) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(candidate),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setSaved(data);
      setCandidate(null);
      setMessage("Hotel location saved.");
    } catch (error) {
      setMessage(error instanceof Error && error.message ? error.message : "Couldn’t save the hotel location. Try again.");
    } finally {
      setSaving(false);
    }
  }

  function previewManualLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setConfirmed(false);
    setCandidate({
      latitude: Number(fields.get("latitude")),
      longitude: Number(fields.get("longitude")),
      locationAccuracyMetres: null,
    });
    setMessage("");
  }

  return <section className={styles.section} aria-labelledby="hotel-location-heading">
    <h2 id="hotel-location-heading">Hotel location</h2>
    <p>Stand outside near the hotel entrance. Allow location access, then review the pin and its accuracy before saving.</p>
    {loading && <p>Loading saved location…</p>}
    {saved && <><strong>Saved location</strong><Coordinates location={saved} /></>}
    <button type="button" onClick={capture} disabled={loading || capturing || saving}>
      {capturing ? "Capturing location…" : "Capture Hotel Location"}
    </button>
    <details className={styles.preview}>
      <summary>Enter coordinates from Google Maps</summary>
      <p className={styles.coordinates}><a href={hotelMap} target="_blank" rel="noreferrer">Find Aja-leye on Google Maps</a></p>
      <p>Drop a pin on the hotel entrance. On a phone, press and hold the spot on the map. On Windows, right-click the spot. Copy the latitude and longitude below.</p>
      <form className={styles.manual} onSubmit={previewManualLocation}>
        <label>Latitude <input name="latitude" type="number" min="-90" max="90" step="any" required /></label>
        <label>Longitude <input name="longitude" type="number" min="-180" max="180" step="any" required /></label>
        <button type="submit" disabled={loading || capturing || saving}>Preview Location</button>
      </form>
    </details>
    {candidate && <div className={styles.preview}>
      <strong>New location</strong>
      <Coordinates location={candidate} />
      <p><label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> I checked that this pin is at the hotel entrance.</label></p>
      <button type="button" onClick={save} disabled={saving || !confirmed}>
        {saving ? "Saving…" : saved ? "Replace Saved Location" : "Save Hotel Location"}
      </button>
    </div>}
    {message && <p role="status">{message}</p>}
  </section>;
}
