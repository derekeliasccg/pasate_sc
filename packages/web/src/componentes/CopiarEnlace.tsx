// Botón "Copiar enlace" de la URL propia de una pantalla (Req. 7.11). Usa el portapapeles si el
// navegador lo ofrece; si no está disponible o falla, muestra el enlace en un campo de solo
// lectura, ya seleccionado, para copiarlo a mano.
import { useEffect, useId, useRef, useState } from 'react';
import { useHref } from 'react-router';

type Estado = 'inicial' | 'copiado' | 'manual';

export function CopiarEnlace({ ruta }: { ruta: string }) {
  const href = useHref(ruta);
  const url = new URL(href, window.location.origin).toString();
  const [estado, setEstado] = useState<Estado>('inicial');
  const campo = useRef<HTMLInputElement>(null);
  const idCampo = useId();

  useEffect(() => setEstado('inicial'), [url]);
  useEffect(() => {
    if (estado === 'manual') campo.current?.select();
  }, [estado]);

  async function copiar() {
    const portapapeles = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!portapapeles?.writeText) {
      setEstado('manual');
      return;
    }
    try {
      await portapapeles.writeText(url);
      setEstado('copiado');
    } catch {
      setEstado('manual');
    }
  }

  return (
    <div className="copiar-enlace">
      <button type="button" className="boton-secundario" onClick={() => void copiar()}>
        Copiar enlace
      </button>
      <p role="status" className="ayuda">
        {estado === 'copiado' ? 'Enlace copiado.' : ''}
      </p>
      {estado === 'manual' && (
        <div className="campo">
          <label htmlFor={idCampo}>No pudimos copiar el enlace. Cópialo desde aquí:</label>
          <input id={idCampo} ref={campo} type="url" readOnly value={url} onFocus={(ev) => ev.currentTarget.select()} />
        </div>
      )}
    </div>
  );
}
