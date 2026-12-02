import { useEffect, useMemo, useRef, useState } from "react";
import {
  PURPOSE_OPTIONS,
  buildItemsFromPurposes,
  createInitialProfiles,
  getDefaultDeparture,
} from "./data/presets";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

async function syncPushSubscription(profile) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return { ok: false, reason: "Push qoʻllab-quvvatlanmaydi" };
  }

  const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!vapidKey) {
    return { ok: false, reason: "VITE_VAPID_PUBLIC_KEY topilmadi" };
  }

  if (!profile.departureAt) {
    return { ok: false, reason: "Avval joʻnash vaqtini belgilang" };
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
  }

  const missingCritical = profile.items
    .filter((i) => i.critical && !i.packed)
    .map((i) => i.name);
  const unpackedCount = profile.items.filter((i) => !i.packed).length;

  const res = await fetch("/api/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subscription: sub.toJSON(),
      trip: {
        id: profile.id,
        label: profile.destination.trim() || profile.title,
        departureAt: profile.departureAt,
        missingCritical,
        unpackedCount,
      },
    }),
  });

  if (!res.ok) {
    return { ok: false, reason: "Serverga yuborishda xatolik" };
  }

  return { ok: true };
}

async function toggleNotification() {
    if (activeProfile.notifyEnabled) {
      updateActiveProfile((p) => ({ ...p, notifyEnabled: false }));
      return;
    }

    let permission =
      typeof Notification !== "undefined" ? Notification.permission : "denied";
    if (permission === "default" && typeof Notification !== "undefined") {
      permission = await Notification.requestPermission();
    }

    if (permission !== "granted") {
      setInAppBanner(
        "Bildirishnoma ruxsati berilmadi. Brauzer sozlamalaridan ruxsat bering."
      );
      return;
    }

    updateActiveProfile((p) => ({ ...p, notifyEnabled: true }));

    try {
      const synced = await syncPushSubscription(activeProfile);
      if (synced.ok) {
        setInAppBanner(
          "30 daqiqalik Push eslatma yoqildi (lock screen'da ham ishlaydi)."
        );
      } else {
        setInAppBanner(`Eslatma yoqildi, lekin push sinxronlanmadi: ${synced.reason}`);
      }
    } catch (_) {
      setInAppBanner("Push obunani ulashda xatolik yuz berdi.");
    }
  }

const STORAGE_KEY = "trip_readiness_pwa_v4";

function formatCountdown(departureStr, now) {
  if (!departureStr) return { text: "Sana belgilanmagan", urgent: false };
  const target = new Date(departureStr).getTime();
  if (Number.isNaN(target)) return { text: "Notoʻgʻri sana", urgent: false };

  const diff = target - now;
  if (diff <= 0) {
    return { text: "Joʻnash vaqti keldi!", urgent: true };
  }

  const totalMins = Math.floor(diff / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  if (days > 0) {
    return { text: `${days} kun ${hours} soat qoldi`, urgent: false };
  }
  return {
    text: `${hours} soat ${mins} daqiqa qoldi`,
    urgent: hours === 0 && mins <= 30,
  };
}

function playAlertTone() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  } catch (_) {}
}

export default function App() {
  const [store, setStore] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(saved?.profiles) && saved.profiles.length > 0) {
        return {
          activeId: saved.activeId || saved.profiles[0].id,
          profiles: saved.profiles,
        };
      }
    } catch (_) {}
    const initial = createInitialProfiles();
    return { activeId: initial[0].id, profiles: initial };
  });

  const activeProfile = useMemo(
    () =>
      store.profiles.find((p) => p.id === store.activeId) || store.profiles[0],
    [store]
  );

  // Yig'iladigan bo'limlar holati (mobil ekranda muhim joylar darhol ko'rinishi uchun)
  const [tripDetailsOpen, setTripDetailsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  // Yangi profil formasi
  const [showNewProfile, setShowNewProfile] = useState(false);
  const [profTitle, setProfTitle] = useState("");
  const [profDest, setProfDest] = useState("");
  const [profPurposes, setProfPurposes] = useState(["overnight"]);

  // Buyum qo'shish va filtr
  const [newName, setNewName] = useState("");
  const [newCritical, setNewCritical] = useState(false);
  const [filterMode, setFilterMode] = useState("all"); // all | unpacked | critical | packed
  const [searchQuery, setSearchQuery] = useState("");

  // Vaqt, PWA va bildirishnomalar
  const [now, setNow] = useState(() => Date.now());
  const [installPrompt, setInstallPrompt] = useState(null);
  const [inAppBanner, setInAppBanner] = useState("");
  const [shareFeedback, setShareFeedback] = useState("");
  const fileInputRef = useRef(null);

  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }, [store]);

  useEffect(() => {
    if (!activeProfile?.notifyEnabled || !activeProfile?.departureAt) return;
    syncPushSubscription(activeProfile).catch(() => {});
  }, [
    activeProfile?.id,
    activeProfile?.notifyEnabled,
    activeProfile?.departureAt,
    activeProfile?.destination,
    activeProfile?.title,
    activeProfile?.items,
  ]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // 30 daqiqa oldin bildirishnoma tekshiruvi
  useEffect(() => {
    const currentProfiles = storeRef.current.profiles;
    const thirtyMinsMs = 30 * 60 * 1000;

    currentProfiles.forEach((prof) => {
      if (!prof.notifyEnabled || !prof.departureAt) return;
      if (prof.notifiedForDeparture === prof.departureAt) return;

      const target = new Date(prof.departureAt).getTime();
      if (Number.isNaN(target)) return;

      const diff = target - now;
      if (diff > 0 && diff <= thirtyMinsMs) {
        const missingCrit = prof.items.filter((i) => i.critical && !i.packed);
        const unpacked = prof.items.filter((i) => !i.packed);
        const label = prof.destination.trim() || prof.title;

        let body = `${label} safariga joʻnashga 30 daqiqa qoldi! `;
        if (missingCrit.length > 0) {
          body += `Muhim buyumlar qolgan: ${missingCrit.map((i) => i.name).join(", ")}.`;
        } else if (unpacked.length > 0) {
          body += `Yana ${unpacked.length} ta buyum olinmagan.`;
        } else {
          body += "Barcha buyumlar tayyor!";
        }

        setStore((prev) => ({
          ...prev,
          profiles: prev.profiles.map((p) =>
            p.id === prof.id ? { ...p, notifiedForDeparture: prof.departureAt } : p
          ),
        }));
        setInAppBanner(body);
        playAlertTone();

        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          if ("serviceWorker" in navigator) {
            navigator.serviceWorker.ready
              .then((reg) =>
                reg.showNotification("Joʻnashga 30 daqiqa qoldi!", {
                  body,
                  icon: "/icon.svg",
                  tag: `trip-30m-${prof.id}`,
                })
              )
              .catch(() => new Notification("Joʻnashga 30 daqiqa qoldi!", { body }));
          } else {
            new Notification("Joʻnashga 30 daqiqa qoldi!", { body });
          }
        }
      }
    });
  }, [now]);

  function updateActiveProfile(updater) {
    setStore((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === activeProfile.id ? updater(p) : p
      ),
    }));
  }

  function toggleNewPurpose(pid) {
    setProfPurposes((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]
    );
  }

  function handleCreateProfile(e) {
    e.preventDefault();
    const title = profTitle.trim() || profDest.trim() || "Yangi safar";
    const newProfile = {
      id: `prof-${Date.now()}`,
      title,
      destination: profDest.trim(),
      purposes: profPurposes,
      departureAt: getDefaultDeparture(),
      notifyEnabled: false,
      notifiedForDeparture: "",
      items: buildItemsFromPurposes(profPurposes),
    };

    setStore((prev) => ({
      activeId: newProfile.id,
      profiles: [...prev.profiles, newProfile],
    }));
    setProfTitle("");
    setProfDest("");
    setProfPurposes(["overnight"]);
    setShowNewProfile(false);
    setFilterMode("all");
  }

  function deleteActiveProfile() {
    if (store.profiles.length <= 1) return;
    setStore((prev) => {
      const remaining = prev.profiles.filter((p) => p.id !== activeProfile.id);
      return {
        activeId: remaining[0].id,
        profiles: remaining,
      };
    });
  }

  function toggleProfilePurpose(pid) {
    const exists = activeProfile.purposes.includes(pid);
    const nextPurposes = exists
      ? activeProfile.purposes.filter((id) => id !== pid)
      : [...activeProfile.purposes, pid];

    updateActiveProfile((p) => {
      let nextItems = [...p.items];
      if (!exists) {
        const purposeObj = PURPOSE_OPTIONS.find((opt) => opt.id === pid);
        if (purposeObj) {
          purposeObj.items.forEach((candidate, idx) => {
            const alreadyInList = nextItems.some(
              (existing) => existing.name.toLowerCase() === candidate.name.toLowerCase()
            );
            if (!alreadyInList) {
              nextItems.unshift({
                id: `itm-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
                name: candidate.name,
                critical: candidate.critical,
                weight: candidate.weight,
                packed: false,
              });
            }
          });
        }
      }
      return { ...p, purposes: nextPurposes, items: nextItems };
    });
  }

  async function toggleNotification() {
    if (activeProfile.notifyEnabled) {
      updateActiveProfile((p) => ({ ...p, notifyEnabled: false }));
      return;
    }

    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      await Notification.requestPermission();
    }
    updateActiveProfile((p) => ({ ...p, notifyEnabled: true }));
  }

function sendTestNotification() {
    const label = activeProfile.destination.trim() || activeProfile.title;
    const msg = `${label}: 30 daqiqa oldingi eslatma sinovi ishladi!`;
    setInAppBanner(msg);
    playAlertTone();

    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification("Sinov eslatmasi", {
              body: msg,
              icon: "/icon.svg",
              vibrate: [200, 100, 200],
            })
          )
          .catch(() => {});
      }
    }
  }

  async function handleInstall() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = activeProfile.items.filter((item) => {
      if (q && !item.name.toLowerCase().includes(q)) return false;
      if (filterMode === "unpacked") return !item.packed;
      if (filterMode === "packed") return item.packed;
      if (filterMode === "critical") return item.critical;
      return true;
    });

    const unpacked = filtered.filter((item) => !item.packed);
    const packed = filtered.filter((item) => item.packed);
    return [...unpacked, ...packed];
  }, [activeProfile.items, filterMode, searchQuery]);

  const stats = useMemo(() => {
    const items = activeProfile.items;
    const totalWeight = items.reduce((acc, item) => acc + item.weight, 0);
    const packedWeight = items.reduce(
      (acc, item) => (item.packed ? acc + item.weight : acc),
      0
    );
    const score = totalWeight > 0 ? Math.round((packedWeight / totalWeight) * 100) : 0;
    const missingCritical = items.filter((item) => item.critical && !item.packed);
    const unpackedCount = items.filter((item) => !item.packed).length;
    const criticalCount = items.filter((item) => item.critical).length;

    let statusText = "Tayyor emas";
    let statusTone = "danger";
    if (score >= 80 && missingCritical.length === 0) {
      statusText = "Yoʻlga tayyor";
      statusTone = "ok";
    } else if (score >= 40) {
      statusText = "Jarayonda";
      statusTone = "warn";
    }

    return { score, missingCritical, unpackedCount, criticalCount, statusText, statusTone };
  }, [activeProfile.items]);

  const departureInfo = useMemo(
    () => formatCountdown(activeProfile.departureAt, now),
    [activeProfile.departureAt, now]
  );

  function addItem(e) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;

    const newItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      critical: newCritical,
      weight: newCritical ? 20 : 10,
      packed: false,
    };

    updateActiveProfile((p) => ({ ...p, items: [newItem, ...p.items] }));
    setNewName("");
    setNewCritical(false);
  }

  function toggleItem(id) {
    updateActiveProfile((p) => ({
      ...p,
      items: p.items.map((item) =>
        item.id === id ? { ...item, packed: !item.packed } : item
      ),
    }));
  }

  function removeItem(id) {
    updateActiveProfile((p) => ({
      ...p,
      items: p.items.filter((item) => item.id !== id),
    }));
  }

  function clearChecks() {
    updateActiveProfile((p) => ({
      ...p,
      items: p.items.map((item) => ({ ...item, packed: false })),
    }));
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(store, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `safar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function importJson(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed?.profiles) && parsed.profiles.length > 0) {
          setStore({
            activeId: parsed.activeId || parsed.profiles[0].id,
            profiles: parsed.profiles,
          });
          setInAppBanner("Zaxira fayli muvaffaqiyatli yuklandi!");
        }
      } catch (_) {
        setInAppBanner("JSON faylni oʻqishda xatolik yuz berdi.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  async function shareChecklist() {
    const dest = activeProfile.destination.trim() || activeProfile.title;
    const timeFormatted = activeProfile.departureAt
      ? activeProfile.departureAt.replace("T", " ")
      : "Belgilanmagan";
    const lines = [
      `🎒 ${dest} — Tayyorlik: ${stats.score}%`,
      `🕒 Joʻnash vaqti: ${timeFormatted}`,
      "",
      ...visibleItems.map(
        (i) => `${i.packed ? "✅" : "⬜"} ${i.name}${i.critical ? " (Muhim)" : ""}`
      ),
    ];
    const text = lines.join("\n");

    if (navigator.share) {
      try {
        await navigator.share({ title: `${dest} roʻyxati`, text });
        return;
      } catch (_) {}
    }

    try {
      await navigator.clipboard.writeText(text);
      setShareFeedback("Nusxalandi!");
      setTimeout(() => setShareFeedback(""), 2500);
    } catch (_) {}
  }

  const activeFilterLabel =
    filterMode === "unpacked"
      ? `Olinmagan (${stats.unpackedCount})`
      : filterMode === "critical"
      ? `Muhim (${stats.criticalCount})`
      : filterMode === "packed"
      ? `Olingan (${activeProfile.items.length - stats.unpackedCount})`
      : `Barchasi (${activeProfile.items.length})`;

  return (
    <main className="container">
      <header className="header">
        <div>
          <h1>Packing & Trip Readiness</h1>
          <p className="subtitle">Har bir safarga xotirjam va tayyor chiqing</p>
        </div>
        {installPrompt && (
          <button type="button" onClick={handleInstall} className="btn-install">
            Oʻrnatish
          </button>
        )}
      </header>

      {inAppBanner && (
        <div className="toast-banner" role="alert">
          <span>🔔 {inAppBanner}</span>
          <button type="button" onClick={() => setInAppBanner("")} className="toast-close">
            ×
          </button>
        </div>
      )}

      {/* 1. Safar profillari paneli */}
      <nav className="profiles-bar" aria-label="Safar profillari">
        {store.profiles.map((prof) => (
          <button
            key={prof.id}
            type="button"
            onClick={() => setStore((prev) => ({ ...prev, activeId: prof.id }))}
            className={`profile-tab ${prof.id === activeProfile.id ? "active" : ""}`}
          >
            {prof.title}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowNewProfile((v) => !v)}
          className="profile-tab add-tab"
        >
          {showNewProfile ? "Yopish" : "+ Yangi"}
        </button>
      </nav>

      {/* Yangi safar profili (yig'iladigan) */}
      {showNewProfile && (
        <form className="card new-profile-card" onSubmit={handleCreateProfile}>
          <h2 className="section-title">Yangi safar profili</h2>
          <div className="two-cols">
            <input
              type="text"
              value={profTitle}
              onChange={(e) => setProfTitle(e.target.value)}
              placeholder="Profil nomi (masalan: Dam olish)"
              className="text-input"
              required
            />
            <input
              type="text"
              value={profDest}
              onChange={(e) => setProfDest(e.target.value)}
              placeholder="Manzil (masalan: Samarqand)"
              className="text-input"
            />
          </div>
          <p className="field-label" style={{ marginTop: "10px" }}>
            Safar maqsadlari (buyumlar avtomatik qoʻshiladi):
          </p>
          <div className="chips-wrap">
            {PURPOSE_OPTIONS.map((opt) => {
              const selected = profPurposes.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleNewPurpose(opt.id)}
                  className={`purpose-chip ${selected ? "selected" : ""}`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <button type="submit" className="btn-primary full-btn">
            Profilni yaratish
          </button>
        </form>
      )}

      {/* 2. MUHIM: Tayyorgarlik darajasi (doim ochiq) */}
      <section className="card score-card">
        <div className="score-header">
          <div>
            <span className="score-value">{stats.score}%</span>
            <span className="score-sub">
              {stats.unpackedCount > 0
                ? `${stats.unpackedCount} ta buyum olinmagan`
                : "Barcha buyumlar olindi"}
            </span>
          </div>
          <div className="score-right">
            <span className={`pill pill-${stats.statusTone}`}>{stats.statusText}</span>
            <span className={`countdown-badge ${departureInfo.urgent ? "is-urgent" : ""}`}>
              {departureInfo.text}
            </span>
          </div>
        </div>

        <div className="progress-track">
          <div
            className={`progress-fill fill-${stats.statusTone}`}
            style={{ width: `${stats.score}%` }}
          />
        </div>

        {stats.missingCritical.length > 0 && (
          <div className="alert">
            <strong>Kritik buyumlar qolgan:</strong>{" "}
            {stats.missingCritical.map((i) => i.name).join(", ")}
          </div>
        )}
      </section>

      {/* 3. YIG'ILADIGAN: Safar tafsilotlari (Manzil, vaqt, maqsadlar, eslatma) */}
      <section className="card collapsible-card">
        <button
          type="button"
          className="collapse-header"
          onClick={() => setTripDetailsOpen((v) => !v)}
          aria-expanded={tripDetailsOpen}
        >
          <div className="collapse-summary">
            <span className="collapse-title">
              📍 {activeProfile.destination.trim() || "Manzil kiritilmagan"}
            </span>
            <span className="collapse-meta">
              {activeProfile.notifyEnabled ? "🔔 Eslatma yoqilgan" : "Vaqt va maqsadlar"}
            </span>
          </div>
          <span className={`chevron ${tripDetailsOpen ? "is-open" : ""}`}>▾</span>
        </button>

        {tripDetailsOpen && (
          <div className="collapse-body">
            <div className="two-cols">
              <input
                type="text"
                value={activeProfile.destination}
                onChange={(e) =>
                  updateActiveProfile((p) => ({ ...p, destination: e.target.value }))
                }
                placeholder="Qayerga boriladi..."
                className="text-input"
              />
              <input
                type="datetime-local"
                value={activeProfile.departureAt}
                onChange={(e) =>
                  updateActiveProfile((p) => ({
                    ...p,
                    departureAt: e.target.value,
                    notifiedForDeparture: "",
                  }))
                }
                className="datetime-input"
              />
            </div>

            <div className="purpose-section">
              <span className="field-label">Maqsadga koʻra tezkor buyumlar:</span>
              <div className="chips-wrap">
                {PURPOSE_OPTIONS.map((opt) => {
                  const selected = activeProfile.purposes.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleProfilePurpose(opt.id)}
                      className={`purpose-chip ${selected ? "selected" : ""}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="notify-row">
              <button
                type="button"
                onClick={toggleNotification}
                className={`notify-btn ${activeProfile.notifyEnabled ? "is-on" : ""}`}
              >
                {activeProfile.notifyEnabled
                  ? "🔔 30 daqiqa oldin eslatma: Yoqilgan"
                  : "🔕 30 daqiqa oldin eslatmani yoqish"}
              </button>
              {activeProfile.notifyEnabled && (
                <button type="button" onClick={sendTestNotification} className="test-btn">
                  Sinash
                </button>
              )}
            </div>

            {store.profiles.length > 1 && (
              <button
                type="button"
                onClick={deleteActiveProfile}
                className="del-prof-btn full-del-btn"
              >
                Ushbu profilni oʻchirish
              </button>
            )}
          </div>
        )}
      </section>

      {/* 4. MUHIM: Tezkor buyum qo'shish */}
      <form className="add-row" onSubmit={addItem}>
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Yangi buyum qoʻshish..."
          className="input"
        />
        <label className="check-chip">
          <input
            type="checkbox"
            checked={newCritical}
            onChange={(e) => setNewCritical(e.target.checked)}
          />
          <span>Muhim</span>
        </label>
        <button type="submit" className="btn-primary">
          Qoʻshish
        </button>
      </form>

      {/* 5. YIG'ILADIGAN: Filtrlar va qidiruv */}
      <section className="card collapsible-card compact-card" aria-label="Filtrlar">
        <button
          type="button"
          className="collapse-header"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
        >
          <div className="collapse-summary">
            <span className="collapse-title">🔍 Filtr va qidiruv</span>
            <span className="collapse-meta">
              {searchQuery ? `“${searchQuery}” · ` : ""}
              {activeFilterLabel}
            </span>
          </div>
          <span className={`chevron ${filtersOpen ? "is-open" : ""}`}>▾</span>
        </button>

        {filtersOpen && (
          <div className="collapse-body">
            <div className="filter-tabs">
              <button
                type="button"
                onClick={() => setFilterMode("all")}
                className={`filter-pill ${filterMode === "all" ? "active" : ""}`}
              >
                Barchasi ({activeProfile.items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("unpacked")}
                className={`filter-pill ${filterMode === "unpacked" ? "active" : ""}`}
              >
                Olinmagan ({stats.unpackedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("critical")}
                className={`filter-pill ${filterMode === "critical" ? "active" : ""}`}
              >
                Muhim ({stats.criticalCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("packed")}
                className={`filter-pill ${filterMode === "packed" ? "active" : ""}`}
              >
                Olingan ({activeProfile.items.length - stats.unpackedCount})
              </button>
            </div>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buyumlar ichidan qidirish..."
              className="search-input"
            />
          </div>
        )}
      </section>

      {/* 6. MUHIM: Buyumlar ro'yxati */}
      <section className="list" aria-label="Buyumlar roʻyxati">
        {visibleItems.length === 0 ? (
          <div className="empty-state">Tanlangan filtr boʻyicha buyum topilmadi.</div>
        ) : (
          visibleItems.map((item, idx) => {
            const prevItem = visibleItems[idx - 1];
            const showPackedDivider =
              filterMode === "all" && item.packed && prevItem && !prevItem.packed;

            return (
              <div key={item.id}>
                {showPackedDivider && (
                  <div className="section-divider">
                    <span>Olingan buyumlar</span>
                  </div>
                )}
                <div className={`item-card ${item.packed ? "is-packed" : ""}`}>
                  <label className="item-main">
                    <input
                      type="checkbox"
                      checked={item.packed}
                      onChange={() => toggleItem(item.id)}
                    />
                    <span className="item-title">{item.name}</span>
                  </label>

                  <div className="item-meta">
                    {item.critical && !item.packed && (
                      <span className="badge-crit">Muhim</span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="btn-icon"
                      aria-label="Oʻchirish"
                    >
                      ×
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* 7. Asosiy ulashish va yig'iladigan qo'shimcha vositalar */}
      <footer className="footer-stack">
        <div className="footer-main-row">
          <button type="button" onClick={shareChecklist} className="btn-secondary btn-share">
            {shareFeedback || "📤 Roʻyxatni ulashish"}
          </button>
          <button
            type="button"
            onClick={() => setToolsOpen((v) => !v)}
            className="btn-secondary"
            aria-expanded={toolsOpen}
          >
            {toolsOpen ? "Yopish ▴" : "⚙️ Zaxira va tozalash ▾"}
          </button>
        </div>

        {toolsOpen && (
          <div className="footer-tools-grid">
            <button type="button" onClick={clearChecks} className="btn-secondary">
              Belgilarni tozalash
            </button>
            <button type="button" onClick={exportJson} className="btn-secondary">
              JSON Eksport
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary full-span"
            >
              JSON Import (Zaxirani tiklash)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={importJson}
              style={{ display: "none" }}
            />
          </div>
        )}
      </footer>
    </main>
  );
}