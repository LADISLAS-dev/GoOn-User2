const { buildDefaultBusinessExperience } = require('./businessExperienceService');

const GLACIER_MENU_TEMPLATE = [
  {
    name: { fr: 'Glace vanille artisanale', en: 'House-made vanilla ice cream' },
    description: { fr: 'Une recette onctueuse à personnaliser selon les ingrédients de la maison.', en: 'A creamy house recipe to customize with your own ingredients.' },
    category: { fr: 'Glaces', en: 'Ice cream' },
    imageUrl: 'https://images.unsplash.com/photo-1497034825429-c343d7c6a68f?auto=format&fit=crop&w=900&q=82',
  },
  {
    name: { fr: 'Sorbet mangue', en: 'Mango sorbet' },
    description: { fr: 'Un sorbet fruité; ajuste la recette à tes fruits et allergènes.', en: 'A fruity sorbet; adapt the recipe to your fruit and allergen information.' },
    category: { fr: 'Sorbets', en: 'Sorbet' },
    imageUrl: 'https://images.unsplash.com/photo-1501446529957-6226bd447c46?auto=format&fit=crop&w=900&q=82',
  },
  {
    name: { fr: 'Coupe glacée maison', en: 'House sundae' },
    description: { fr: 'Une coupe à composer avec les parfums et garnitures disponibles.', en: 'A sundae to build from your available flavors and toppings.' },
    category: { fr: 'Desserts', en: 'Desserts' },
    imageUrl: 'https://images.unsplash.com/photo-1560008581-09826d1de69e?auto=format&fit=crop&w=900&q=82',
  },
];

const RESTAURANT_MENU_TEMPLATE = [
  {
    name: { fr: 'Plat du jour', en: 'Daily special' },
    description: { fr: 'Ajoute la recette, les ingrédients et les allergènes avant publication.', en: 'Add the recipe, ingredients, and allergens before publishing.' },
    category: { fr: 'Plats', en: 'Mains' },
    imageUrl: 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=82',
  },
  {
    name: { fr: 'Spécialité maison', en: 'House specialty' },
    description: { fr: 'Personnalise cette suggestion selon la carte de ton restaurant.', en: 'Customize this suggestion to match your restaurant menu.' },
    category: { fr: 'Plats', en: 'Mains' },
    imageUrl: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=900&q=82',
  },
  {
    name: { fr: 'Boisson maison', en: 'House drink' },
    description: { fr: 'Ajoute ta boisson et ses ingrédients avant de la proposer.', en: 'Add your drink and ingredients before offering it.' },
    category: { fr: 'Boissons', en: 'Drinks' },
    imageUrl: 'https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=900&q=82',
  },
];

const CATEGORY_IMAGE_SETS = {
  education: [
    'photo-1503676260728-1c00da094a0b',
    'photo-1427504494785-3a9ca7044f45',
    'photo-1509062522246-3755977927d7',
  ],
  property: [
    'photo-1600596542815-ffad4c1539a9',
    'photo-1600607687939-ce8a6c25118c',
    'photo-1600585154340-be6161a56a0c',
  ],
  agriculture: [
    'photo-1500382017468-9049fed747ef',
    'photo-1499529112087-3cb3b73cec95',
    'photo-1500937386664-56d1dfef3854',
  ],
  retail: [
    'photo-1441986300917-64674bd600d8',
    'photo-1472851294608-062f824d29cc',
    'photo-1556742049-0cfed4f6a45d',
  ],
  pets: [
    'photo-1543466835-00a7907e9de1',
    'photo-1534361960057-19889db9621e',
    'photo-1517849845537-4d257902454a',
  ],
  cleaning: [
    'photo-1581578731548-c64695cc6952',
    'photo-1527515637462-cff94eecc1ac',
    'photo-1585421514284-efb74c2b69ba',
  ],
  garden: [
    'photo-1416879595882-3373a0480b5b',
    'photo-1558618666-fcd25c85cd64',
    'photo-1466692476868-aef1dfb1e735',
  ],
};

function categoryImages(imageSet) {
  return CATEGORY_IMAGE_SETS[imageSet]?.map((photoId) => `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=1400&q=82`);
}

const STARTER_TEMPLATES = {
  '1': {
    description: {
      fr: 'Solutions numériques et accompagnement technologique pour les entreprises.',
      en: 'Digital solutions and technology support for growing businesses.',
    },
    images: [
      'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Audit technologique', 'Technology audit', 'Évaluation de vos outils et recommandations prioritaires.', 'Review of your tools with practical recommendations.'],
      ['Accompagnement numérique', 'Digital consulting', 'Un accompagnement adapté à vos objectifs et à votre équipe.', 'Guidance tailored to your goals and team.'],
      ['Atelier de formation', 'Team workshop', 'Une session pratique pour renforcer les compétences de votre équipe.', 'A practical session to build your team’s skills.'],
    ],
  },
  '2': {
    description: {
      fr: 'Cuisine généreuse et plats préparés avec soin dans une ambiance accueillante.',
      en: 'Thoughtful cooking and generous dishes served in a welcoming atmosphere.',
    },
    images: [
      'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1559339352-11d035aa65de?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Menu déjeuner', 'Lunch menu', 'Une sélection de plats préparés chaque jour.', 'A selection of freshly prepared daily dishes.'],
      ['Menu découverte', 'Tasting menu', 'Découvrez plusieurs spécialités dans un même menu.', 'Explore several house specialties in one menu.'],
      ['Événement privé', 'Private event', 'Une formule à personnaliser pour vos événements.', 'A customizable option for private events.'],
    ],
    menuSuggestions: RESTAURANT_MENU_TEMPLATE,
  },
  glacier: {
    description: {
      fr: 'Glaces et sorbets préparés avec soin, à personnaliser selon les parfums disponibles.',
      en: 'Carefully prepared ice creams and sorbets, customized to the flavors you offer.',
    },
    images: [
      'https://images.unsplash.com/photo-1497034825429-c343d7c6a68f?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1501446529957-6226bd447c46?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1560008581-09826d1de69e?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Coupe glacée', 'Ice cream sundae', 'Compose une coupe avec les parfums et garnitures disponibles.', 'Build a sundae from available flavors and toppings.'],
      ['Sorbets artisanaux', 'House-made sorbets', 'Des sorbets préparés selon les fruits de saison.', 'Sorbet made with seasonal fruit.'],
      ['Commande événement', 'Event order', 'Prépare des desserts glacés pour les événements privés.', 'Prepare frozen desserts for private events.'],
    ],
    menuSuggestions: GLACIER_MENU_TEMPLATE,
  },
  '3': {
    description: {
      fr: 'Prestations beauté et bien-être adaptées à vos envies, sur rendez-vous.',
      en: 'Beauty and wellness services tailored to you, available by appointment.',
    },
    images: [
      'https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1600948836101-f9ffda59d250?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Consultation personnalisée', 'Personal consultation', 'Un échange pour choisir la prestation qui vous convient.', 'A consultation to choose the right service for you.'],
      ['Soin signature', 'Signature treatment', 'Une prestation complète adaptée à vos besoins.', 'A complete service tailored to your needs.'],
      ['Forfait découverte', 'Introductory package', 'Découvrez plusieurs prestations dans un forfait flexible.', 'Explore several services in a flexible package.'],
    ],
  },
  '4': {
    description: {
      fr: 'Un accompagnement professionnel centré sur l’écoute, le confort et le bien-être.',
      en: 'Professional care focused on listening, comfort, and wellbeing.',
    },
    images: [
      'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1579684385127-1ef15d508118?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1584982751601-97dcc096659c?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Consultation initiale', 'Initial consultation', 'Un premier échange pour comprendre vos besoins.', 'An initial appointment to understand your needs.'],
      ['Suivi personnalisé', 'Personal follow-up', 'Un suivi adapté à votre situation.', 'Follow-up tailored to your situation.'],
      ['Séance de prévention', 'Preventive session', 'Une séance dédiée à l’information et à la prévention.', 'A session focused on information and prevention.'],
    ],
  },
  '8': {
    description: {
      fr: 'Location de véhicules flexible pour vos déplacements professionnels et personnels.',
      en: 'Flexible vehicle rentals for business and personal travel.',
    },
    images: [
      'https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1502161254066-6c74afbf07aa?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Location à la journée', 'Daily rental', 'Un véhicule disponible pour vos déplacements à la journée.', 'A vehicle for your daily travel needs.'],
      ['Location longue durée', 'Long-term rental', 'Une formule flexible pour les séjours prolongés.', 'A flexible option for extended stays.'],
      ['Livraison du véhicule', 'Vehicle delivery', 'Renseignez-vous sur la livraison à votre adresse.', 'Ask about delivery to your location.'],
    ],
  },
  '27': {
    description: {
      fr: 'Services automobiles pratiques et accompagnement adapté à votre véhicule.',
      en: 'Practical automotive services and support for your vehicle.',
    },
    images: [
      'https://images.unsplash.com/photo-1486262715619-67b85e0b08d3?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1487754180451-c456f719a1fc?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1486006920555-c77dcf18193c?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Diagnostic du véhicule', 'Vehicle diagnostic', 'Un contrôle initial pour identifier les besoins du véhicule.', 'An initial check to identify vehicle needs.'],
      ['Entretien courant', 'Routine maintenance', 'Planifiez un entretien adapté à votre véhicule.', 'Schedule maintenance suited to your vehicle.'],
      ['Conseil automobile', 'Automotive consultation', 'Obtenez des conseils avant votre prochaine intervention.', 'Get advice before your next service.'],
    ],
  },
  '17': {
    description: {
      fr: 'Conseil professionnel et accompagnement concret pour faire avancer vos projets.',
      en: 'Professional advice and practical support to move your projects forward.',
    },
    images: [
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Diagnostic stratégique', 'Strategy review', 'Clarifiez vos priorités et les prochaines étapes.', 'Clarify priorities and practical next steps.'],
      ['Accompagnement opérationnel', 'Operations consulting', 'Un accompagnement adapté aux défis de votre activité.', 'Support tailored to your business challenges.'],
      ['Atelier d’équipe', 'Team workshop', 'Un atelier pratique autour d’un objectif partagé.', 'A practical workshop built around a shared goal.'],
    ],
  },
  '28': {
    description: {
      fr: 'Photographie créative pour vos portraits, événements et projets professionnels.',
      en: 'Creative photography for portraits, events, and business projects.',
    },
    images: [
      'https://images.unsplash.com/photo-1452587925148-ce544e77e70d?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1542038784456-1ea8e935640e?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Séance portrait', 'Portrait session', 'Une séance préparée selon votre style et vos besoins.', 'A session planned around your style and needs.'],
      ['Couverture événement', 'Event coverage', 'Une couverture photo adaptée à votre événement.', 'Photo coverage tailored to your event.'],
      ['Photographie commerciale', 'Commercial photography', 'Des images prêtes à valoriser votre activité.', 'Images ready to showcase your business.'],
    ],
  },
  default: {
    description: {
      fr: 'Des services professionnels conçus autour de vos besoins.',
      en: 'Professional services designed around your needs.',
    },
    images: [
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=1400&q=82',
      'https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=1400&q=82',
    ],
    services: [
      ['Consultation découverte', 'Discovery consultation', 'Un échange pour définir vos besoins et vos objectifs.', 'A conversation to define your needs and goals.'],
      ['Service personnalisé', 'Tailored service', 'Une prestation adaptée à votre situation.', 'A service tailored to your situation.'],
      ['Accompagnement professionnel', 'Professional support', 'Un accompagnement flexible pour votre projet.', 'Flexible support for your project.'],
    ],
  },
};

const CATEGORY_STARTER_PROFILES = {
  '5': {
    description: { fr: 'Cours et formations adaptés aux objectifs de chaque apprenant.', en: 'Courses and training tailored to each learner’s goals.' },
    services: [['Cours particuliers', 'One-to-one tutoring'], ['Atelier thématique', 'Themed workshop'], ['Préparation aux examens', 'Exam preparation']],
    imageSource: '1',
    imageSet: 'education',
  },
  '6': {
    description: { fr: 'Accompagnement financier et administratif à définir selon votre activité et votre cadre professionnel.', en: 'Financial and administrative support shaped around your business and professional scope.' },
    services: [['Consultation financière', 'Financial consultation'], ['Analyse budgétaire', 'Budget review'], ['Accompagnement administratif', 'Administrative support']],
    imageSource: '17',
  },
  '7': {
    description: { fr: 'Services immobiliers pour présenter des biens, organiser des visites et accompagner les projets.', en: 'Real estate services to present properties, arrange viewings, and support client plans.' },
    services: [['Estimation de bien', 'Property valuation'], ['Visite immobilière', 'Property viewing'], ['Accompagnement locatif', 'Rental support']],
    imageSource: '17',
    imageSet: 'property',
  },
  '9': {
    description: { fr: 'Hébergement et accueil pensés pour rendre chaque séjour simple et agréable.', en: 'Hospitality and stays designed to make every visit comfortable and straightforward.' },
    services: [['Séjour en chambre', 'Room stay'], ['Accueil de groupe', 'Group stay'], ['Réservation événementielle', 'Event booking']],
    imageSource: '2',
  },
  '10': {
    description: { fr: 'Créations, spectacles et expériences culturelles à découvrir ou à réserver.', en: 'Creative work, performances, and cultural experiences to explore or book.' },
    services: [['Prestation artistique', 'Artistic performance'], ['Atelier créatif', 'Creative workshop'], ['Production événementielle', 'Event production']],
    imageSource: '28',
  },
  '11': {
    description: { fr: 'Activités sportives et accompagnement pour progresser à son rythme.', en: 'Sports and coaching experiences that help people progress at their own pace.' },
    services: [['Séance individuelle', 'One-to-one session'], ['Cours collectif', 'Group class'], ['Programme d’entraînement', 'Training plan']],
    imageSource: '3',
  },
  '12': {
    description: { fr: 'Fabrication et production adaptées aux spécifications et volumes de vos clients.', en: 'Manufacturing and production tailored to your clients’ specifications and volumes.' },
    services: [['Fabrication sur mesure', 'Custom manufacturing'], ['Série de production', 'Production run'], ['Contrôle qualité', 'Quality inspection']],
    imageSource: '1',
  },
  '13': {
    description: { fr: 'Produits agricoles et services de proximité présentés selon les saisons et disponibilités.', en: 'Agricultural products and local services presented by season and availability.' },
    services: [['Produits de saison', 'Seasonal produce'], ['Visite de l’exploitation', 'Farm visit'], ['Livraison de récolte', 'Harvest delivery']],
    imageSource: '2',
    imageSet: 'agriculture',
  },
  '14': {
    description: { fr: 'Travaux et projets de construction préparés selon les besoins du chantier.', en: 'Construction projects and services planned around each site’s requirements.' },
    services: [['Évaluation de chantier', 'Site assessment'], ['Travaux de rénovation', 'Renovation work'], ['Entretien du bâtiment', 'Building maintenance']],
    imageSource: '27',
  },
  '15': {
    description: { fr: 'Une sélection de produits à découvrir, comparer et commander auprès de votre commerce.', en: 'A selection of products to discover, compare, and order from your shop.' },
    services: [['Sélection de produits', 'Product selection'], ['Conseil en boutique', 'In-store advice'], ['Préparation de commande', 'Order preparation']],
    imageSource: '2',
    imageSet: 'retail',
  },
  '16': {
    description: { fr: 'Services juridiques présentés par un professionnel habilité, selon son domaine d’exercice.', en: 'Legal services offered by a qualified professional within their authorized practice area.' },
    services: [['Consultation initiale', 'Initial consultation'], ['Relecture de documents', 'Document review'], ['Suivi de dossier', 'Case follow-up']],
    imageSource: '17',
  },
  '18': {
    description: { fr: 'Stratégie marketing et communication adaptées aux objectifs de votre activité.', en: 'Marketing and communications support tailored to your business goals.' },
    services: [['Diagnostic marketing', 'Marketing review'], ['Stratégie de campagne', 'Campaign strategy'], ['Création de contenu', 'Content production']],
    imageSource: '28',
  },
  '19': {
    description: { fr: 'Solutions de stockage, préparation et suivi des marchandises pour votre activité.', en: 'Storage, fulfillment, and goods tracking solutions for your operations.' },
    services: [['Espace de stockage', 'Storage space'], ['Préparation de commandes', 'Order fulfillment'], ['Gestion des stocks', 'Inventory handling']],
    imageSource: '8',
  },
  '20': {
    description: { fr: 'Services autour de l’énergie et des installations, adaptés à votre périmètre d’intervention.', en: 'Energy and utility services tailored to your authorized service area.' },
    services: [['Évaluation énergétique', 'Energy assessment'], ['Conseil en installation', 'Installation consultation'], ['Entretien périodique', 'Scheduled maintenance']],
    imageSource: '1',
  },
  '21': {
    description: { fr: 'Solutions de télécommunication et de connectivité pour particuliers et entreprises.', en: 'Telecommunications and connectivity solutions for people and businesses.' },
    services: [['Installation de connectivité', 'Connectivity setup'], ['Configuration réseau', 'Network configuration'], ['Assistance technique', 'Technical support']],
    imageSource: '1',
  },
  '22': {
    description: { fr: 'Contenus, publications et projets éditoriaux à créer, produire ou diffuser.', en: 'Editorial content and publishing projects to create, produce, or distribute.' },
    services: [['Conception éditoriale', 'Editorial planning'], ['Production média', 'Media production'], ['Préparation de publication', 'Publication preparation']],
    imageSource: '28',
  },
  '23': {
    description: { fr: 'Accompagnement des équipes et processus de ressources humaines.', en: 'Support for teams and human resources processes.' },
    services: [['Accompagnement au recrutement', 'Recruitment support'], ['Diagnostic RH', 'HR review'], ['Atelier d’équipe', 'Team workshop']],
    imageSource: '17',
  },
  '24': {
    description: { fr: 'Services environnementaux pour évaluer les besoins et améliorer les pratiques au quotidien.', en: 'Environmental services to assess needs and improve everyday practices.' },
    services: [['Diagnostic environnemental', 'Environmental review'], ['Plan de gestion des déchets', 'Waste management plan'], ['Conseil en pratiques durables', 'Sustainable practices advice']],
    imageSource: '2',
  },
  '25': {
    description: { fr: 'Objets et créations artisanales réalisés en petites séries ou sur commande.', en: 'Handcrafted goods and creative work made in small batches or to order.' },
    services: [['Création sur mesure', 'Custom creation'], ['Réparation artisanale', 'Craft repair'], ['Atelier découverte', 'Introductory workshop']],
    imageSource: '28',
  },
  '26': {
    description: { fr: 'Services de soin, de garde et de bien-être pour les animaux de compagnie.', en: 'Care, boarding, and wellbeing services for companion animals.' },
    services: [['Garde d’animaux', 'Pet sitting'], ['Toilettage', 'Grooming'], ['Promenade accompagnée', 'Dog walking']],
    imageSource: '3',
    imageSet: 'pets',
  },
  '29': {
    description: { fr: 'Séjours, visites et expériences de voyage à organiser selon les envies des voyageurs.', en: 'Stays, tours, and travel experiences planned around each traveler’s interests.' },
    services: [['Préparation d’itinéraire', 'Itinerary planning'], ['Visite guidée', 'Guided tour'], ['Coordination de séjour', 'Stay coordination']],
    imageSource: '8',
  },
  '30': {
    description: { fr: 'Organisation et coordination d’événements privés ou professionnels.', en: 'Planning and coordination for private and business events.' },
    services: [['Planification d’événement', 'Event planning'], ['Coordination le jour J', 'On-the-day coordination'], ['Installation du lieu', 'Venue setup']],
    imageSource: '28',
  },
  '31': {
    description: { fr: 'Prestations de sécurité adaptées aux besoins du site et aux autorisations applicables.', en: 'Security services tailored to site needs and applicable licensing requirements.' },
    services: [['Évaluation des besoins', 'Security assessment'], ['Surveillance de site', 'Site monitoring'], ['Plan de prévention', 'Prevention plan']],
    imageSource: '27',
  },
  '32': {
    description: { fr: 'Interventions de plomberie et de chauffage planifiées selon les besoins du logement ou du site.', en: 'Plumbing and HVAC work planned around the needs of each property or site.' },
    services: [['Installation sanitaire', 'Plumbing installation'], ['Recherche de fuite', 'Leak inspection'], ['Entretien chauffage', 'Heating maintenance']],
    imageSource: '27',
  },
  '33': {
    description: { fr: 'Services électriques réalisés dans le respect des normes et habilitations applicables.', en: 'Electrical services performed in line with applicable standards and qualifications.' },
    services: [['Diagnostic électrique', 'Electrical inspection'], ['Installation électrique', 'Electrical installation'], ['Dépannage', 'Troubleshooting']],
    imageSource: '27',
  },
  '34': {
    description: { fr: 'Prestations de nettoyage adaptées aux espaces résidentiels et professionnels.', en: 'Cleaning services tailored to residential and commercial spaces.' },
    services: [['Nettoyage régulier', 'Regular cleaning'], ['Nettoyage approfondi', 'Deep cleaning'], ['Nettoyage de fin de bail', 'Move-out cleaning']],
    imageSource: '3',
    imageSet: 'cleaning',
  },
  '35': {
    description: { fr: 'Conception et entretien d’espaces verts selon les saisons et les besoins du terrain.', en: 'Landscape design and garden care shaped by the seasons and the site.' },
    services: [['Conception de jardin', 'Garden design'], ['Entretien paysager', 'Landscape maintenance'], ['Plantation saisonnière', 'Seasonal planting']],
    imageSource: '2',
    imageSet: 'garden',
  },
  '36': {
    description: { fr: 'Impression, signalétique et création graphique pour vos supports de communication.', en: 'Printing, signage, and graphic design for your communication materials.' },
    services: [['Commande d’impression', 'Print order'], ['Création de supports', 'Marketing materials'], ['Impression grand format', 'Large-format printing']],
    imageSource: '28',
  },
  '37': {
    description: { fr: 'Conception et évolution de logiciels selon les besoins et priorités de votre projet.', en: 'Software design and development shaped around your project needs and priorities.' },
    services: [['Cadrage de projet', 'Project discovery'], ['Développement logiciel', 'Software development'], ['Maintenance applicative', 'Application maintenance']],
    imageSource: '1',
  },
  '38': {
    description: { fr: 'Identités visuelles et créations graphiques pour vos supports imprimés et numériques.', en: 'Visual identities and graphic design for print and digital materials.' },
    services: [['Identité de marque', 'Brand identity'], ['Design éditorial', 'Editorial design'], ['Supports numériques', 'Digital assets']],
    imageSource: '28',
  },
  '39': {
    description: { fr: 'Conception et réalisation de sites web adaptés aux besoins de votre activité.', en: 'Web design and development tailored to your business needs.' },
    services: [['Conception de site web', 'Website design'], ['Intégration e-commerce', 'E-commerce integration'], ['Maintenance de site', 'Website maintenance']],
    imageSource: '1',
  },
  '40': {
    description: { fr: 'Création de contenus pour présenter votre activité sur les canaux choisis.', en: 'Content creation to present your business across the channels you choose.' },
    services: [['Stratégie de contenu', 'Content strategy'], ['Production photo et vidéo', 'Photo and video production'], ['Rédaction de contenus', 'Copywriting']],
    imageSource: '28',
  },
};

function getCategoryStarterTemplate(key, locale) {
  const profile = CATEGORY_STARTER_PROFILES[key];
  if (!profile) return null;
  const imageTemplate = STARTER_TEMPLATES[profile.imageSource] || STARTER_TEMPLATES.default;
  const services = profile.services.map(([nameFr, nameEn]) => {
    const name = locale === 'fr' ? nameFr : nameEn;
    return [
      nameFr,
      nameEn,
      `${nameFr} à personnaliser selon les besoins et les disponibilités de votre entreprise.`,
      `${nameEn}, tailored to your business needs and availability.`,
    ];
  });
  return {
    description: profile.description[locale],
    images: categoryImages(profile.imageSet) || imageTemplate.images,
    services,
  };
}

function getBusinessStarterTemplate({ businessTypeId, language = 'fr', selectedServices = [], companyName = '', description = '' }) {
  const key = String(businessTypeId || '').trim();
  const locale = language === 'fr' ? 'fr' : 'en';
  const glacierBusiness = key === '2' && /glacier|ice cream|gelato|sorbet/i.test(`${companyName} ${description}`);
  const template = glacierBusiness
    ? STARTER_TEMPLATES.glacier
    : STARTER_TEMPLATES[key] || getCategoryStarterTemplate(key, locale) || STARTER_TEMPLATES.default;
  const serviceImageAt = (index) => template.images[index % template.images.length] || template.images[0] || '';
  const serviceDrafts = Array.isArray(selectedServices) && selectedServices.length
    ? selectedServices.slice(0, 6).map((service, index) => ({
      name: String(service?.name || '').trim().slice(0, 120),
      description: String(service?.description || '').trim().slice(0, 500),
      category: String(service?.category || '').trim().slice(0, 36),
      image: String(service?.image || service?.imageUrl || serviceImageAt(index)).trim(),
      imageSource: String(service?.image || service?.imageUrl ? 'owner' : 'industry-template'),
    })).filter((service) => service.name)
    : template.services.map(([nameFr, nameEn, descriptionFr, descriptionEn], index) => ({
      name: locale === 'fr' ? nameFr : nameEn,
      description: locale === 'fr' ? descriptionFr : descriptionEn,
      image: serviceImageAt(index),
      imageSource: 'industry-template',
    }));

  return {
    description: template.description[locale],
    businessExperience: buildDefaultBusinessExperience(key, locale),
    carouselImages: [template.images[0]],
    galleryImages: template.images.slice(1),
    services: serviceDrafts,
    menuSuggestions: (template.menuSuggestions || []).map((item) => ({
      name: item.name[locale],
      description: item.description[locale],
      category: item.category[locale],
      imageUrl: item.imageUrl,
    })),
  };
}

module.exports = {
  getBusinessStarterTemplate,
};
