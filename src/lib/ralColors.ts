// Kuratierte Auswahl gut unterscheidbarer RAL-Farbtöne (HEX ohne #).
// Quelle: offizielle RAL-Classic-Übersicht. Liste bewusst breit, damit pro
// Mitarbeiter ein eindeutiger Ton wählbar ist.
export type RalColor = { ral: string; name: string; hex: string };

export const RAL_COLORS: RalColor[] = [
  // Gelb-/Orangetöne
  { ral: "RAL 1015", name: "Hellelfenbein", hex: "E6D690" },
  { ral: "RAL 1018", name: "Zinkgelb", hex: "F8F32B" },
  { ral: "RAL 1021", name: "Rapsgelb", hex: "F3DA0B" },
  { ral: "RAL 1023", name: "Verkehrsgelb", hex: "FAD201" },
  { ral: "RAL 1028", name: "Melonengelb", hex: "FFAB00" },
  { ral: "RAL 1037", name: "Sonnengelb", hex: "F39F18" },
  { ral: "RAL 2003", name: "Pastellorange", hex: "F69220" },
  { ral: "RAL 2004", name: "Reinorange", hex: "E25303" },
  { ral: "RAL 2008", name: "Hellrotorange", hex: "F44611" },
  { ral: "RAL 2011", name: "Tieforange", hex: "EC7C25" },

  // Rottöne
  { ral: "RAL 3000", name: "Feuerrot", hex: "AF2B1E" },
  { ral: "RAL 3001", name: "Signalrot", hex: "A52019" },
  { ral: "RAL 3003", name: "Rubinrot", hex: "9B111E" },
  { ral: "RAL 3013", name: "Tomatenrot", hex: "9C322E" },
  { ral: "RAL 3015", name: "Hellrosa", hex: "E89CAE" },
  { ral: "RAL 3016", name: "Korallenrot", hex: "AB2524" },
  { ral: "RAL 3020", name: "Verkehrsrot", hex: "C1121C" },
  { ral: "RAL 3027", name: "Himbeerrot", hex: "C21B4B" },

  // Violett-/Pinktöne
  { ral: "RAL 4001", name: "Rotlila", hex: "6D3F5B" },
  { ral: "RAL 4003", name: "Erikaviolett", hex: "C63678" },
  { ral: "RAL 4005", name: "Blaulila", hex: "6C4675" },
  { ral: "RAL 4008", name: "Signalviolett", hex: "924E7D" },
  { ral: "RAL 4010", name: "Telemagenta", hex: "CF3476" },

  // Blautöne
  { ral: "RAL 5002", name: "Ultramarinblau", hex: "20214F" },
  { ral: "RAL 5005", name: "Signalblau", hex: "1E2460" },
  { ral: "RAL 5010", name: "Enzianblau", hex: "0E294B" },
  { ral: "RAL 5012", name: "Lichtblau", hex: "3481B8" },
  { ral: "RAL 5015", name: "Himmelblau", hex: "2874A6" },
  { ral: "RAL 5017", name: "Verkehrsblau", hex: "063971" },
  { ral: "RAL 5018", name: "Türkisblau", hex: "3F888F" },
  { ral: "RAL 5021", name: "Wasserblau", hex: "256D7B" },
  { ral: "RAL 5024", name: "Pastellblau", hex: "5D9B9B" },

  // Grüntöne
  { ral: "RAL 6000", name: "Patinagrün", hex: "327662" },
  { ral: "RAL 6001", name: "Smaragdgrün", hex: "287233" },
  { ral: "RAL 6002", name: "Laubgrün", hex: "2D572C" },
  { ral: "RAL 6005", name: "Moosgrün", hex: "0F4336" },
  { ral: "RAL 6011", name: "Resedagrün", hex: "6C7156" },
  { ral: "RAL 6017", name: "Maigrün", hex: "4C9141" },
  { ral: "RAL 6018", name: "Gelbgrün", hex: "57A639" },
  { ral: "RAL 6021", name: "Blassgrün", hex: "89AC76" },
  { ral: "RAL 6024", name: "Verkehrsgrün", hex: "008351" },
  { ral: "RAL 6027", name: "Lichtgrün", hex: "81C0BB" },
  { ral: "RAL 6029", name: "Minzgrün", hex: "007243" },
  { ral: "RAL 6033", name: "Minttürkis", hex: "478A84" },

  // Grau-/Brauntöne
  { ral: "RAL 7001", name: "Silbergrau", hex: "8F999F" },
  { ral: "RAL 7004", name: "Signalgrau", hex: "9EA0A1" },
  { ral: "RAL 7011", name: "Eisengrau", hex: "434B4D" },
  { ral: "RAL 7016", name: "Anthrazitgrau", hex: "293133" },
  { ral: "RAL 7035", name: "Lichtgrau", hex: "CBD0CC" },
  { ral: "RAL 7037", name: "Staubgrau", hex: "7D8471" },
  { ral: "RAL 7040", name: "Fenstergrau", hex: "9DA1AA" },
  { ral: "RAL 8001", name: "Ockerbraun", hex: "9E6B30" },
  { ral: "RAL 8003", name: "Lehmbraun", hex: "7E4B26" },
  { ral: "RAL 8007", name: "Rehbraun", hex: "6F4E37" },
  { ral: "RAL 8011", name: "Nussbraun", hex: "5A3A29" },
  { ral: "RAL 8016", name: "Mahagonibraun", hex: "4D3D2A" },
  { ral: "RAL 8017", name: "Schokoladenbraun", hex: "45322E" },
  { ral: "RAL 8023", name: "Orangebraun", hex: "A65E2E" },
  { ral: "RAL 8024", name: "Beigebraun", hex: "79553D" },

  // Hell/Neutral
  { ral: "RAL 9001", name: "Cremeweiß", hex: "FDF4E3" },
  { ral: "RAL 9002", name: "Grauweiß", hex: "E7EBDA" },
  { ral: "RAL 9010", name: "Reinweiß", hex: "F4F4F4" },
];

export function findRalByHex(hex: string): RalColor | undefined {
  const h = hex.replace(/^#/, "").toUpperCase();
  return RAL_COLORS.find((c) => c.hex.toUpperCase() === h);
}
