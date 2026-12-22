// Rutas de la Pasate_Web. Sin Sesion solo se pueden abrir /ingresar y /registro (Req. 7.1); todo lo demás
// pasa por <RutaProtegida>, que decide el menú con el Rol de `GET /yo` (Req. 1.9).
import { Navigate, Route, Routes } from 'react-router';
import { NoEncontrada, Proximamente, RutaProtegida, SoloRol } from './componentes/Rutas';
import { Catalogo } from './pantallas/Catalogo';
import { FichaEvento } from './pantallas/FichaEvento';
import { Ingresar } from './pantallas/Ingresar';
import { MiPerfil } from './pantallas/MiPerfil';
import { MisEventos } from './pantallas/MisEventos';
import { MisReservas } from './pantallas/MisReservas';
import { PublicarEvento } from './pantallas/PublicarEvento';
import { Registro } from './pantallas/Registro';
import { ReservasEvento } from './pantallas/ReservasEvento';

export function RutasApp() {
  return (
    <Routes>
      <Route path="/ingresar" element={<Ingresar />} />
      <Route path="/registro" element={<Registro />} />
      <Route element={<RutaProtegida />}>
        <Route index element={<Navigate to="/catalogo" replace />} />
        <Route path="/catalogo" element={<Catalogo />} />
        <Route path="/eventos/:id" element={<FichaEvento />} />
        <Route
          path="/mis-reservas"
          element={
            <SoloRol rol="ESTUDIANTE">
              <MisReservas />
            </SoloRol>
          }
        />
        <Route path="/clubes" element={<Proximamente titulo="Clubes" />} />
        <Route path="/indicadores" element={<Proximamente titulo="Indicadores" />} />
        <Route path="/perfil" element={<MiPerfil />} />
        <Route
          path="/org/eventos"
          element={
            <SoloRol rol="ORGANIZADOR">
              <MisEventos />
            </SoloRol>
          }
        />
        <Route
          path="/org/eventos/:id"
          element={
            <SoloRol rol="ORGANIZADOR">
              <ReservasEvento />
            </SoloRol>
          }
        />
        <Route
          path="/org/eventos/nuevo"
          element={
            <SoloRol rol="ORGANIZADOR">
              <PublicarEvento />
            </SoloRol>
          }
        />
        <Route
          path="/org/club"
          element={
            <SoloRol rol="ORGANIZADOR">
              <Proximamente titulo="Mi club" />
            </SoloRol>
          }
        />
        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  );
}
