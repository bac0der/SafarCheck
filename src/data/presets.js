export const BASE_ITEMS = [
  { name: "Pasport / ID va bank karta", critical: true, weight: 25 },
  { name: "Telefon va quvvatlagich", critical: true, weight: 25 },
  { name: "Naqd pul (yoʻlkira uchun)", critical: true, weight: 20 },
];

export const PURPOSE_OPTIONS = [
  {
    id: "work_study",
    label: "💻 Ish / Oʻqish",
    items: [
      { name: "Noutbuk va zaryadka", critical: true, weight: 25 },
      { name: "Talaba / ish guvohnomasi", critical: true, weight: 15 },
      { name: "Daftar va ruchka", critical: false, weight: 10 },
      { name: "Quloqchin", critical: false, weight: 10 },
    ],
  },
  {
    id: "overnight",
    label: "🛏️ Tunab qolish",
    items: [
      { name: "Almashtirish kiyimlar", critical: false, weight: 15 },
      { name: "Tish choʻtkasi va shaxsiy gigiyena", critical: false, weight: 12 },
      { name: "Powerbank va kabel", critical: true, weight: 18 },
    ],
  },
  {
    id: "cold_weather",
    label: "🧥 Sovuq / Yomgʻir",
    items: [
      { name: "Issiq kurtka yoki sviter", critical: true, weight: 20 },
      { name: "Soyabon yoki yomgʻirpoʻsh", critical: false, weight: 12 },
    ],
  },
  {
    id: "health_nature",
    label: "🩹 Dori / Tabiat",
    items: [
      { name: "Zarur dorilar va birinchi yordam", critical: true, weight: 25 },
      { name: "Ichimlik suvi va yengil tamaddi", critical: false, weight: 12 },
    ],
  },
  {
    id: "barber_tools",
    label: "✂️ Ish anjomlari",
    items: [
      { name: "Asosiy ish asboblari toʻplami", critical: true, weight: 25 },
      { name: "Tozalash va dezinfeksiya vositasi", critical: false, weight: 12 },
    ],
  },
];

export function buildItemsFromPurposes(purposeIds) {
  const map = new Map();
  BASE_ITEMS.forEach((item) => map.set(item.name, { ...item }));

  purposeIds.forEach((pid) => {
    const found = PURPOSE_OPTIONS.find((p) => p.id === pid);
    if (!found) return;
    found.items.forEach((item) => {
      if (!map.has(item.name)) {
        map.set(item.name, { ...item });
      }
    });
  });

  return Array.from(map.values()).map((item, idx) => ({
    id: `itm-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    name: item.name,
    critical: item.critical,
    weight: item.weight,
    packed: false,
  }));
}

export function getDefaultDeparture() {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setHours(9, 0, 0, 0);
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

export function createInitialProfiles() {
  return [
    {
      id: "prof-weekend",
      title: "Qisqa safar",
      destination: "",
      purposes: ["overnight"],
      departureAt: getDefaultDeparture(),
      notifyEnabled: false,
      notifiedForDeparture: "",
      items: buildItemsFromPurposes(["overnight"]),
    },
    {
      id: "prof-study",
      title: "Oʻqish / Ish",
      destination: "Universitet",
      purposes: ["work_study"],
      departureAt: getDefaultDeparture(),
      notifyEnabled: false,
      notifiedForDeparture: "",
      items: buildItemsFromPurposes(["work_study"]),
    },
  ];
}
