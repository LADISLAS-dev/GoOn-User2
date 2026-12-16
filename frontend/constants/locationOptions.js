// Common service-area choices. Users can always enter another value from the picker.
export const LOCATION_OPTIONS = {
  Gabon: {
    Estuaire: ['Libreville', 'Owendo', 'Akanda', 'Ntoum', 'Cocobeach', 'Kango'],
    'Haut-Ogooué': ['Franceville', 'Moanda', 'Mounana', 'Okondja', 'Akiéni', 'Lékoni'],
    'Moyen-Ogooué': ['Lambaréné', 'Ndjolé'],
    Ngounié: ['Mouila', 'Fougamou', 'Ndendé', 'Lébamba'],
    Nyanga: ['Tchibanga', 'Moabi', 'Mayumba'],
    'Ogooué-Ivindo': ['Makokou', 'Booué', 'Ovan'],
    'Ogooué-Lolo': ['Koulamoutou', 'Lastoursville'],
    'Ogooué-Maritime': ['Port-Gentil', 'Gamba', 'Omboué'],
    'Woleu-Ntem': ['Oyem', 'Bitam', 'Mitzic', 'Minvoul', 'Médouneu'],
  },
  Cameroun: {
    Centre: ['Yaoundé', 'Mbalmayo'],
    Littoral: ['Douala', 'Édéa'],
    Ouest: ['Bafoussam', 'Dschang'],
    Sud: ['Ebolowa', 'Kribi'],
  },
  Congo: {
    Brazzaville: ['Brazzaville'],
    'Pointe-Noire': ['Pointe-Noire'],
    Niari: ['Dolisie'],
  },
  'République démocratique du Congo': {
    Kinshasa: ['Kinshasa'],
    'Haut-Katanga': ['Lubumbashi', 'Likasi'],
    'Nord-Kivu': ['Goma'],
    'Sud-Kivu': ['Bukavu'],
  },
  'Guinée équatoriale': {
    Littoral: ['Bata'],
    Bioko: ['Malabo'],
  },
  Tchad: {
    'N’Djamena': ['N’Djamena'],
    'Logone Occidental': ['Moundou'],
    'Moyen-Chari': ['Sarh'],
  },
  'République centrafricaine': {
    Bangui: ['Bangui'],
    Ouham: ['Bossangoa'],
    Lobaye: ['Mbaïki'],
  },
  Nigeria: {
    Lagos: ['Lagos'],
    'Abuja FCT': ['Abuja'],
    Rivers: ['Port Harcourt'],
  },
  Sénégal: {
    Dakar: ['Dakar', 'Rufisque'],
    Thiès: ['Thiès', 'Mbour'],
    'Saint-Louis': ['Saint-Louis'],
    Diourbel: ['Touba'],
  },
  "Côte d'Ivoire": {
    Abidjan: ['Abidjan'],
    Yamoussoukro: ['Yamoussoukro'],
    Vallée: ['Bouaké'],
  },
  Bénin: {
    Littoral: ['Cotonou'],
    Atlantique: ['Abomey-Calavi'],
    Borgou: ['Parakou'],
  },
  Togo: {
    Maritime: ['Lomé'],
    Plateaux: ['Atakpamé'],
  },
  France: {
    'Île-de-France': ['Paris', 'Saint-Denis'],
    'Auvergne-Rhône-Alpes': ['Lyon', 'Grenoble'],
    "Provence-Alpes-Côte d'Azur": ['Marseille', 'Nice'],
    Occitanie: ['Toulouse', 'Montpellier'],
  },
  Canada: {
    Québec: ['Montréal', 'Québec'],
    Ontario: ['Toronto', 'Ottawa'],
    'Colombie-Britannique': ['Vancouver'],
    Alberta: ['Calgary', 'Edmonton'],
  },
  'États-Unis': {
    Texas: ['Dallas', 'Houston', 'Austin'],
    Californie: ['Los Angeles', 'San Francisco'],
    'New York': ['New York'],
    Floride: ['Miami'],
  },
  Belgique: {
    'Bruxelles-Capitale': ['Bruxelles'],
    Wallonie: ['Liège', 'Namur'],
    Flandre: ['Anvers', 'Gand'],
  },
  Suisse: {
    Genève: ['Genève'],
    Vaud: ['Lausanne'],
    Zurich: ['Zurich'],
  },
  Maroc: {
    'Casablanca-Settat': ['Casablanca'],
    'Rabat-Salé-Kénitra': ['Rabat'],
    'Marrakech-Safi': ['Marrakech'],
  },
  Algérie: {
    Alger: ['Alger'],
    Oran: ['Oran'],
    Constantine: ['Constantine'],
  },
  Tunisie: {
    Tunis: ['Tunis'],
    Sfax: ['Sfax'],
    Sousse: ['Sousse'],
  },
  'Afrique du Sud': {
    Gauteng: ['Johannesburg', 'Pretoria'],
    'Cap-Occidental': ['Le Cap'],
    'KwaZulu-Natal': ['Durban'],
  },
  Kenya: {
    Nairobi: ['Nairobi'],
    Mombasa: ['Mombasa'],
  },
  Allemagne: {
    Berlin: ['Berlin'],
    Bavière: ['Munich'],
    'Rhénanie-du-Nord-Westphalie': ['Cologne'],
  },
  Espagne: {
    Madrid: ['Madrid'],
    Catalogne: ['Barcelone'],
    Andalousie: ['Séville'],
  },
  Portugal: {
    Lisbonne: ['Lisbonne'],
    Porto: ['Porto'],
  },
  'Royaume-Uni': {
    Angleterre: ['Londres', 'Manchester'],
    Écosse: ['Édimbourg'],
    'Pays de Galles': ['Cardiff'],
  },
  Chine: {
    Pékin: ['Pékin'],
    Shanghai: ['Shanghai'],
    Guangdong: ['Guangzhou', 'Shenzhen'],
  },
  Inde: {
    Delhi: ['New Delhi'],
    Maharashtra: ['Mumbai', 'Pune'],
    Karnataka: ['Bengaluru'],
  },
  Brésil: {
    'São Paulo': ['São Paulo'],
    'Rio de Janeiro': ['Rio de Janeiro'],
  },
};

export const NEIGHBORHOOD_OPTIONS = {
  Libreville: [
    'Centre-ville', 'Glass', 'Louis', 'Nkembo', 'Lalala', 'Plainte', 'Charbonnages',
    'Mont-Bouët', 'Awendje', 'Bel-Air', 'Mindoubé', 'Ondogo', 'Sibang', 'Avorbam',
    'Nzeng-Ayong', 'Angondjé', 'Malibé', 'Owendo', 'Union Square',
  ],
  'Port-Gentil': ['Centre-ville', 'Balise', 'Salsa', 'Grand Village', 'Nouveau Port'],
  Franceville: ['Centre-ville', 'Awendje', 'Mvengue', 'Plateau'],
  Oyem: ['Centre-ville', 'Assok', 'Nkomo'],
  Lambaréné: ['Centre-ville', 'Adouma', 'Isaac'],
  Dakar: ['Plateau', 'Médina', 'Point E', 'Almadies', 'Parcelles Assainies'],
  Douala: ['Akwa', 'Bonanjo', 'Bonapriso', 'Deido'],
  Yaoundé: ['Centre-ville', 'Bastos', 'Mvog-Mbi', 'Essos'],
  Abidjan: ['Cocody', 'Plateau', 'Marcory', 'Yopougon'],
  Brazzaville: ['Centre-ville', 'Bacongo', 'Poto-Poto'],
  Kinshasa: ['Gombe', 'Limete', 'Lingwala'],
  Paris: ['Centre', 'Montmartre', 'Bastille'],
  Montréal: ['Centre-ville', 'Plateau', 'Rosemont'],
  Dallas: ['Downtown', 'Uptown', 'Oak Lawn'],
  'New York': ['Manhattan', 'Brooklyn', 'Queens'],
};

export function getCountryOptions() {
  return Object.keys(LOCATION_OPTIONS);
}

export function getStateOptions(country) {
  return Object.keys(LOCATION_OPTIONS[country] || {});
}

export function getCityOptions(country, state) {
  const states = LOCATION_OPTIONS[country] || {};
  if (state && states[state]) return states[state];
  return [...new Set(Object.values(states).flat())];
}

export function getNeighborhoodOptions(city) {
  return NEIGHBORHOOD_OPTIONS[city] || [];
}
