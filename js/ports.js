// Puertos predefinidos (posición aproximada de la bocana / dársena).
// Si un puerto queda ligeramente en tierra, el planificador lo "engancha" al punto de mar más cercano.
window.SJ = window.SJ || {};
SJ.PORTS = [
  // España — Mediterráneo
  ['Barcelona', 'Cataluña', 41.372, 2.183], ['Tarragona', 'Cataluña', 41.104, 1.236],
  ['Valencia', 'Comunidad Valenciana', 39.446, -0.318], ['Dénia', 'Comunidad Valenciana', 38.842, 0.112],
  ['Alicante', 'Comunidad Valenciana', 38.337, -0.481], ['Cartagena', 'Murcia', 37.594, -0.983],
  ['Almería', 'Andalucía', 36.832, -2.466], ['Málaga', 'Andalucía', 36.712, -4.415],
  ['Puerto Banús (Marbella)', 'Andalucía', 36.483, -4.952], ['Ceuta', 'Ceuta', 35.893, -5.315],
  // Baleares
  ['Palma de Mallorca', 'Baleares', 39.560, 2.633], ['Alcúdia', 'Baleares', 39.835, 3.140],
  ['Sóller', 'Baleares', 39.797, 2.693], ['Ibiza (Eivissa)', 'Baleares', 38.912, 1.443],
  ['La Savina (Formentera)', 'Baleares', 38.735, 1.415], ['Mahón (Maó)', 'Baleares', 39.887, 4.270],
  ['Ciutadella', 'Baleares', 39.999, 3.833],
  // España — Atlántico y Cantábrico
  ['Gibraltar', 'Gibraltar', 36.142, -5.360], ['Cádiz', 'Andalucía (Atlántico)', 36.535, -6.285],
  ['Mazagón (Huelva)', 'Andalucía (Atlántico)', 37.128, -6.833], ['Vigo', 'Galicia', 42.240, -8.726],
  ['A Coruña', 'Galicia', 43.368, -8.392], ['Gijón', 'Asturias', 43.546, -5.680],
  ['Santander', 'Cantabria', 43.458, -3.800], ['Getxo (Bilbao)', 'País Vasco', 43.338, -3.020],
  // Canarias
  ['Las Palmas de Gran Canaria', 'Canarias', 28.130, -15.420], ['Santa Cruz de Tenerife', 'Canarias', 28.475, -16.243],
  ['Arrecife', 'Canarias', 28.955, -13.545],
  // Portugal
  ['Lisboa', 'Portugal', 38.700, -9.170], ['Cascais', 'Portugal', 38.692, -9.416],
  ['Leixões (Oporto)', 'Portugal', 41.185, -8.703], ['Portimão', 'Portugal', 37.118, -8.527],
  ['Funchal (Madeira)', 'Portugal', 32.645, -16.910],
  // Francia, Italia, Marruecos
  ['Marsella', 'Francia', 43.295, 5.362], ['Tolón', 'Francia', 43.118, 5.932], ['Niza', 'Francia', 43.695, 7.287],
  ['Ajaccio', 'Córcega', 41.920, 8.742], ['Bastia', 'Córcega', 42.700, 9.452],
  ['Génova', 'Italia', 44.405, 8.920], ['Nápoles', 'Italia', 40.835, 14.260], ['Olbia', 'Cerdeña', 40.923, 9.517],
  ['Cagliari', 'Cerdeña', 39.207, 9.112], ['Palermo', 'Sicilia', 38.128, 13.370], ['Tánger', 'Marruecos', 35.790, -5.808],
  // Caribe y Golfo
  ['Miami', 'EE. UU.', 25.770, -80.165], ['Key West', 'EE. UU.', 24.556, -81.808],
  ['La Habana', 'Cuba', 23.143, -82.355], ['Isla Mujeres (Cancún)', 'México', 21.235, -86.735],
  ['Cozumel', 'México', 20.510, -86.955], ['San Juan', 'Puerto Rico', 18.465, -66.112],
  ['Santo Domingo', 'Rep. Dominicana', 18.468, -69.885], ['Cartagena de Indias', 'Colombia', 10.400, -75.540],
  ['Santa Marta', 'Colombia', 11.245, -74.222], ['Colón', 'Panamá', 9.360, -79.905],
  // Pacífico americano
  ['Ciudad de Panamá (Amador)', 'Panamá', 8.915, -79.528], ['Puerto Vallarta', 'México', 20.655, -105.255],
  ['La Paz', 'México', 24.160, -110.320], ['Ensenada', 'México', 31.855, -116.630],
  ['Callao', 'Perú', -12.045, -77.155], ['Valparaíso', 'Chile', -33.030, -71.625],
  ['Puerto Montt', 'Chile', -41.480, -72.945],
  // Atlántico sur
  ['Buenos Aires', 'Argentina', -34.585, -58.355], ['Mar del Plata', 'Argentina', -38.040, -57.530],
  ['Montevideo', 'Uruguay', -34.905, -56.215], ['Punta del Este', 'Uruguay', -34.962, -54.948],
  ['Río de Janeiro', 'Brasil', -22.905, -43.170]
].map(([name, region, lat, lon]) => ({ name, region, lat, lon }));
