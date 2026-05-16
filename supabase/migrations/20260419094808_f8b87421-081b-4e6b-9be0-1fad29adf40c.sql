
-- ============= EMPLOYEES =============
CREATE TABLE public.employees (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '9DC3E6',
  pin_hash TEXT NOT NULL,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  weekly_hours NUMERIC NOT NULL DEFAULT 40,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============= PROJECTS =============
CREATE TABLE public.projects (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  projektnummer TEXT NOT NULL UNIQUE,
  kunde TEXT NOT NULL DEFAULT '',
  projektname TEXT NOT NULL DEFAULT '',
  archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_projects_projektnummer ON public.projects(projektnummer);

-- ============= ACTIVITIES =============
CREATE TABLE public.activities (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0
);

-- ============= WORK DESCRIPTIONS =============
CREATE TABLE public.work_descriptions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  label TEXT NOT NULL UNIQUE,
  sort_order INT NOT NULL DEFAULT 0
);

-- ============= HOLIDAYS =============
CREATE TABLE public.holidays (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  date DATE NOT NULL UNIQUE,
  name TEXT NOT NULL,
  factor NUMERIC NOT NULL DEFAULT 1
);

-- ============= TIME ENTRIES =============
CREATE TABLE public.time_entries (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  project_id UUID NOT NULL REFERENCES public.projects(id),
  activity_id UUID NOT NULL REFERENCES public.activities(id),
  description TEXT,
  hours NUMERIC NOT NULL CHECK (hours > 0 AND hours <= 24),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_time_entries_emp_date ON public.time_entries(employee_id, date);
CREATE INDEX idx_time_entries_project ON public.time_entries(project_id);

-- ============= SETTINGS =============
CREATE TABLE public.settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO public.settings (key, value) VALUES ('weekly_hours', '40'), ('current_year', '2026');

-- ============= UPDATED_AT TRIGGER =============
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;
CREATE TRIGGER trg_time_entries_updated BEFORE UPDATE ON public.time_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============= RLS (offen, da PIN-Login ohne supabase-auth) =============
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_descriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

-- Employees: alle dürfen Liste sehen (nur Name/Farbe nötig); pin_hash wird im Frontend nie angezeigt
CREATE POLICY "employees_select" ON public.employees FOR SELECT USING (true);
CREATE POLICY "employees_update" ON public.employees FOR UPDATE USING (true);
CREATE POLICY "employees_insert" ON public.employees FOR INSERT WITH CHECK (true);

CREATE POLICY "projects_all" ON public.projects FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "activities_all" ON public.activities FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "work_descriptions_all" ON public.work_descriptions FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "holidays_all" ON public.holidays FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "time_entries_all" ON public.time_entries FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "settings_all" ON public.settings FOR ALL USING (true) WITH CHECK (true);

-- ============= SEED: EMPLOYEES (PIN: 1234 für alle - SHA-256 hash) =============
-- SHA-256 von '1234' = 03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4
INSERT INTO public.employees (name, color, pin_hash, is_admin, sort_order) VALUES
  ('Adam',     '9DC3E6', '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4', false, 1),
  ('Janina',   'A9D18E', '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4', false, 2),
  ('Merle',    'F4B183', '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4', false, 3),
  ('Nadia',    'FFD966', '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4', false, 4),
  ('Wolfgang', 'C5B0D5', '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4', true,  5);

-- ============= SEED: ACTIVITIES =============
INSERT INTO public.activities (code, label, sort_order) VALUES
  ('MA',   'MA - Maschine', 1),
  ('CNC',  'CNC - Fräsen', 2),
  ('BA',   'BA - Bankraum', 3),
  ('OB',   'OB - Oberfläche', 4),
  ('MO',   'MO - Montage', 5),
  ('Mo',   'Mo - Reparatur', 6),
  ('BB',   'BB - Betrieblich', 7),
  ('SV',   'Service', 8),
  ('AU',   'Aufmaß', 9),
  ('BU',   'Büro Ang. & Rech.', 10),
  ('AV',   'Arbeitsvorbereitung', 11),
  ('KTB',  'Kunden Termin Büro', 12),
  ('KT',   'Kunden Termin', 13);

-- ============= SEED: WORK DESCRIPTIONS =============
INSERT INTO public.work_descriptions (label, sort_order) VALUES
  ('Platten zuschnitt', 1),
  ('Platten zuschnitt & Kante', 2),
  ('zuschnitt abrichten hobeln', 3),
  ('zuschnitt', 4),
  ('abrichten', 5),
  ('hobeln', 6),
  ('fräsen', 7),
  ('grobschliff', 8),
  ('feinschliff', 9),
  ('grob- & feinschliff', 10),
  ('Kanten anleimen', 11),
  ('Kanten schleifen', 12),
  ('Kanten runden o. fasen', 13),
  ('verleimen', 14),
  ('anpassen', 15),
  ('CNC - Programieren', 16),
  ('CNC - Fräsen', 17),
  ('lackieren', 18),
  ('zwischenschliff', 19),
  ('zwischenschliff & lackieren', 20),
  ('streichen', 21),
  ('Laden', 22),
  ('einbauen', 23),
  ('ein- & ausbauen', 24),
  ('versiegeln', 25),
  ('Reparaturarbeiten', 26),
  ('aufräumen', 27);

-- ============= SEED: HOLIDAYS (NRW 2026) =============
INSERT INTO public.holidays (date, name, factor) VALUES
  ('2026-01-01', 'Neujahr', 1),
  ('2026-04-03', 'Karfreitag', 1),
  ('2026-04-06', 'Ostermontag', 1),
  ('2026-05-01', 'Tag der Arbeit', 1),
  ('2026-05-14', 'Christi Himmelfahrt', 1),
  ('2026-05-25', 'Pfingstmontag', 1),
  ('2026-06-04', 'Fronleichnam', 1),
  ('2026-10-03', 'Tag der Deutschen Einheit', 1),
  ('2026-11-01', 'Allerheiligen', 1),
  ('2026-12-24', 'Heiligabend', 0.5),
  ('2026-12-25', '1. Weihnachtstag', 1),
  ('2026-12-26', '2. Weihnachtstag', 1),
  ('2026-12-31', 'Silvester', 0.5);

-- ============= SEED: PROJECTS (162 aus Excel) =============
INSERT INTO public.projects (projektnummer, kunde, projektname) VALUES
  ('Urlaub','Urlaub','Urlaub'),
  ('Krank','Krank','Krank'),
  ('BB','Betrieb','Betriebliche Arbeiten'),
  ('Schule','Schule','Schule'),
  ('26001','Tombergs, Norbert','Kleiderschrank Tombergs'),
  ('26002','Tombergs, Norbert','Tombergs, Norbert'),
  ('26003','Guido, Maria und Constanze','Rahmen GMC'),
  ('26004','Guido, Maria und Constanze','Treppengeländer'),
  ('26005','Guido, Maria und Constanze','Betontreppe GMC'),
  ('26006','Sleuwen, Theodor','Haustür Sleuwen'),
  ('26007','Aengenheyster GbR','Türgriff Kreuzweg 6'),
  ('26008','Aengenheyster, Helene','Boden Dammerstr. 6'),
  ('26009','Guido, Maria und Constanze','Heizkreisverteiler Kasten G.M.C'),
  ('26010','Wienhofen, Isabell','Terrassentür Reparatur'),
  ('26011','Tombergs, Norbert','Regale Abstellraum'),
  ('26012','Kolmans, Hermann-Josef','Türen Wichardstr. 5'),
  ('26013','Naus, Guido','Haustür Meranti'),
  ('26014','Aengenheyster, Marc','Reparatur Rolladenpanzer'),
  ('26015','Aengenheyster, Marc','Reparatur Handlauf'),
  ('26016','Dreide, Wilhelm','Rahmentür weiß'),
  ('26017','Context e.V.','Törchen Context'),
  ('26018','Guido, Maria und Constanze','Balkongeländer'),
  ('26019','Context e.V.','Tür Wintfang'),
  ('26020','Evangelische Kirchengemeinde','ADE-Sicherungsstange'),
  ('26021','Kolmans, Rita','Regalbretter Waldkante'),
  ('26022','Beton - Bohr - Sägetechnik Garden','Rep. Rollo'),
  ('26023','Mummert','Trockenbau  Hospitz Walbeck'),
  ('26024','Guido, Maria und Constanze','Keller Abtrennung'),
  ('26025','Context e.V.','Neuer Boden Fichte'),
  ('26026','Schwenner Tiernahrung','Abdeckung Boden Rinnen'),
  ('26027','Evangelische Kirchengemeinde','Fenster Sonsbeck'),
  ('26028','Aengenheyster, Helene','Küche Dammerstr. 25'),
  ('26029','Kolmans Holding GmbH & Co. KG','WE Blockrahmen'),
  ('26030','Fonk, Bernhard','Balken Fonk'),
  ('26031','Norbert Tombergs','Garage Schränke'),
  ('26032','Norbert Tombergs','HWR Schränke'),
  ('26033','Mark Aengenheyster','Paul Esser. str 6'),
  ('26034','Eheleute Dreide','Rollladenkästen'),
  ('26035','Gido ,Maria und Constanze','Geländer Balkon'),
  ('26036','Atti Schmidt','AK schränke'),
  ('26037','Tombergs, Norbert','Treppenschrank'),
  ('26038','H.J Kolmans Holding','Zimmertüren'),
  ('26039','Ludger Tooten','Zimmertüren'),
  ('26040','Zappe Venloer Str.27','Türgriff reperatur'),
  ('26041','Margarete Hülscher','Bad Ablage'),
  ('26042','Müller Amin','Terrassen fliegengitter'),
  ('26043','Oli van den Berg','Haustüre Meranti'),
  ('26044','Lubjuhn','Fliegengitter'),
  ('26045','Aengenheyster GbR','St.Bernardinstr.8b Rollo defekt Reparatur'),
  ('26046','Lubjuhn','Terrassendach'),
  ('26047','0li von Berg','Alu Terrassendach'),
  ('26048','Aengenheyster, Helene','Rollade Reparatur'),
  ('26049','Schoofs','Glastrennwand'),
  ('26050','Schoofs','Türen'),
  ('25007','Gido ,Maria und Constanze','Innentüre'),
  ('25009','Gido ,Maria und Constanze','Heizkreisverteiler'),
  ('25106','Context e.V.','Windfang'),
  ('25089','Stemen','Rastor Reparatur'),
  ('25092','Fonk, Bernhard','Haustüre'),
  ('25110','Horster, Julia & Peter','Montage Innentüren weißlack'),
  ('25111','Tooten, Ludger','Hauseingangstür montage'),
  ('25112','Polfers, Ludger','Innentüren weiß Walbeck'),
  ('25113','Ammon, Thomas','Außen Treppe WPC'),
  ('25114','An Mey, Kim','TV Wand Weiß & Eiche'),
  ('25115','Ammon, Thomas','Bad Unterschrank Eiche weiß Oel'),
  ('25116','Guido, Maria und Constanze','Bautreppe'),
  ('25119','Müller , Armin','Kastenabdeckung'),
  ('25120','Berkels, Sabrina','Rollade Sabrina'),
  ('25121','Scholten , Sabine','Bauzaun'),
  ('25122','Brings, Heiner & Annette','Fenster Brings'),
  ('25123','Dreide , Jessica & Michael','Dreiecke mit Nut'),
  ('25124','Engh. c/o. RA Seibel , Franz','Defekte Rolladenpanzer'),
  ('25125','Holzland Verbeek GmbH & Co. KG','Koschenbroich Stahlzagen'),
  ('25126','Kolmans, Hermann & Hildegard','Haustüren Wichardstr.'),
  ('25127','Fonk, Bernhard','Innentüren Fonk'),
  ('25128','Fonk, Bernhard','Waschtisch Eiche Astig  /  Fensterbank'),
  ('25129','Garden, Christoph','Podest Lärche'),
  ('25130','Aengenheyster GbR','Garten Tor'),
  ('25131','Context e.V.','Fenster & Haustür Wintfang'),
  ('25132','Horster, Julia & Peter','Ankleidezimmer Einauschrank'),
  ('25133','Heussen, Heinz','Iso tauschen  /   Sockel montage'),
  ('25134','Peeters, Dieter','Fenster Nechstellen / nachschauen'),
  ('25135','Beton - Bohr - Sägetechnik Garden','kl. Tisch Garden'),
  ('25136','Aengenheyster GbR','Rolloaden rep. & Rolladengurtband'),
  ('25137','Aengenheyster GbR','Terassentüre  Lange Str. 18c'),
  ('25138','Hetjens, Bernd','Raffsto'),
  ('25139','Lyhme, Martin','Denkmal Treppe'),
  ('25140','Kolmans, Georg','Sonnen & Fiegen Schutz'),
  ('25141','Dreide , Jessica & Michael','Schrank Dreide'),
  ('25142','Lubjuhn,','Fliegentür Lubjuhn'),
  ('25143','Wienhofen , Stephan','Buche keil Treppe & Geländer'),
  ('25144','Aengenheyster GbR','Reparatur Tür Schloß'),
  ('25145','Stiftung Museum Schloss Moyland','Balken Holzbrücke'),
  ('25146','Fonk, Bernhard','Bett Eiche Rustikal'),
  ('25147','Tooten, Ludger','Trockenbau & Panelle'),
  ('25148','Lyhme, Martin','Waschtisch & Einbauschrank'),
  ('25149','Beton - Bohr - Sägetechnik Garden','Glasschiebetür Garden'),
  ('25150','Kitzmann, Uwe','Fliegengitter Kitzmann'),
  ('25151','Evangelische Kirchengemeinde','Einbruch Reparatur'),
  ('25152','Brings, Heiner & Annette','Rolladenmotor Brings'),
  ('25153','Kolmans, Hermann-Josef','Wiachrdstr. 5 Dachgeschoß WG'),
  ('25154','Sehl,','Innentüren Stumpf Montage'),
  ('25155','Aengenheyster, Helene','Innentüren tauschen - Rolladereparatur'),
  ('25156','Berg, Markus','Trespaplatte'),
  ('25157','Graboswki, Kai','Glasschiebewand'),
  ('25158','Bauherrengemeinschaft','Reparatur Rollade & Fenster'),
  ('25159','Kolmans, Hermann-Josef','Treppengeländer Wichardstr. 9'),
  ('25160','Aengenheyster GbR','Wohnungstüre Rep.'),
  ('25161','A+B HIDES GmbH & Co KG','WC-Türe Einbauen'),
  ('25162','Aengenheyster GbR','Haustüre St. Bernadinst. 8b'),
  ('25164','Aengenheyster GbR','Fenster Rep. Hubertusstr. 115a'),
  ('25165','Aengenheyster GbR','Haustüre Rep.'),
  ('25166','Aengenheyster GbR','Treppenverkleidung Kapellen'),
  ('25167','Tombergs, Norbert','Innentüren & T30 Tür'),
  ('25168','Tombergs, Norbert','Haustür Eiche  &  Basaltgrau'),
  ('25169','Aengenheyster, Helene','Fenster tauschen Wido.Str. 16'),
  ('25170','Kolmans Holding GmbH & Co. KG','WE Türen & Blendrahmen'),
  ('25171','Leenen, Maria','Balkon Balken erneuern'),
  ('25172','Bauherrengemeinschaft','Rollade Reparatur'),
  ('25173','Janßen, Robin','Treppenstufen Eiche natur'),
  ('25174','A+B HIDES GmbH & Co KG','Bank Angenhyster'),
  ('25175','Tooten, Ludger','Bad Fenster'),
  ('25176','A+B HIDES GmbH & Co KG','Pendeltüre'),
  ('25177','Wilms, Simone','Schränke & Arbeitstisch'),
  ('25178','Mokulys,','Glas Lichtausschnitt'),
  ('25179','Guido, Maria und Constanze','Fensterbänke Eiche natur 26 mm'),
  ('25180','Wienhofen , Stephan','Kniestocktüren weiß'),
  ('25181','Wienhofen , Stephan','Einbauschrank KS weiß Treppe'),
  ('25182','Guido, Maria und Constanze','Trockenbau außen & Balkon verkl.'),
  ('25183','Tombergs, Norbert','Treppe Wildeiche mit Weißewangen'),
  ('25184','Tooten, Ludger','Velux Fenster Verkleidung Tooten'),
  ('25185','Wienhofen , Stephan','Treppen Schrank KS weiß'),
  ('25186','Tombergs, Norbert','Laminatboden Tombergs'),
  ('25187','Dreide, Wilhelm','Fenster Dreide W'),
  ('25188','Horster, Julia & Peter','Fliegengitter Horster'),
  ('25189','Kolmans, Hermann-Josef','Zimmertür Wichertstr. 5 Aufarbeitung'),
  ('25190','Scholten , Sabine','Terassenüberdachung Scholten'),
  ('25191','Aengenheyster, Helene','Bretter Zaun'),
  ('25192','Graboswki, Kai','Überdachung Kai'),
  ('25193','Molderings, Armin','Glasscheibe Molderings'),
  ('25194','Franken, Rainer','Wasserschaden Schrank'),
  ('25195','Guido, Maria und Constanze','Nottüre'),
  ('25196','Guido, Maria und Constanze','Parkett'),
  ('25197','Wienhofen , Stephan','Haustüre Wienhofen'),
  ('25198','Guido, Maria und Constanze','Treppe Schmidt'),
  ('25199','Kolmans Holding GmbH & Co. KG','Elten Emmerich Ställe'),
  ('25200','Guido, Maria und Constanze','Balkonfenster innen Leisten'),
  ('25201','Peeters, Dieter','Rolladen Rep. Peters'),
  ('25202','Aengenhyster Helene','Gartentüre Balken Mieterin vossumer Weg 3'),
  ('25203','Guido, Maria und Constanze','Windfang Schmidt'),
  ('25204','Klings,','Boden Klings'),
  ('25205','Kolmans Holding GmbH & Co. KG','Ställe Elten'),
  ('25206','Hasselmann','Schiebetüre'),
  ('25207','Guido, Maria und Constanze','Türen Schmidt'),
  ('25208','Tombergs, Marianne','Boden Tombergs'),
  ('25209','Immobilien GBR','Küche Dammastr. 25');
