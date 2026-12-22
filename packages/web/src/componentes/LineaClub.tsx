// Quién organiza un evento: avatar con las iniciales del club, su nombre y la universidad anfitriona
// con su color de plataforma y su nombre en texto (Req. 14.2, 7.3). La marca "Demo" va junto al
// nombre del club cuando los datos son de demostración (Req. 4.5).
import type { Universidad } from '@pasate/core';
import type { EventoApi } from '../api/tipos';
import { nombreClub } from '../formato';
import { AvatarIniciales, EtiquetaUniversidad, Insignia } from '../ui';

export interface LineaClubProps {
  evento: Pick<EventoApi, 'club' | 'esDemo'> & { universidadAnfitriona: Universidad };
}

export function LineaClub({ evento }: LineaClubProps) {
  const nombre = nombreClub(evento);
  return (
    <div className="linea-club">
      <AvatarIniciales nombre={nombre} universidad={evento.universidadAnfitriona} tamano="sm" decorativo />
      <span className="linea-club-nombre">{nombre}</span>
      <EtiquetaUniversidad universidad={evento.universidadAnfitriona} />
      {evento.esDemo && <Insignia />}
    </div>
  );
}
