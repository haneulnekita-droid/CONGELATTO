import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { OFFICIAL_LOGO_URL } from '../../types/index.ts';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Error inesperado en la aplicación.' };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary capturó:', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    let display = 'Ocurrió un problema al cargar esta sección.';
    if (this.state.message.includes('Missing or insufficient permissions')) {
      display = 'No cuentas con los permisos necesarios para consultar este registro.';
    } else if (this.state.message.includes('Quota exceeded')) {
      display = 'Se alcanzó temporalmente el límite diario de operaciones en la nube.';
    }
    return (
      <div className="min-h-screen bg-[#FFF9F2] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#70452E]/10 p-8 text-center shadow-sm">
          <img
            src={OFFICIAL_LOGO_URL}
            alt="CONGELATTO"
            className="w-24 h-24 object-contain mx-auto mb-4 rounded-2xl"
          />
          <div className="w-12 h-12 rounded-2xl bg-[#FDEEF2] text-[#D95980] flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-[#3B261C] mb-2">Algo salió mal</h2>
          <p className="text-sm text-[#70452E]/80 mb-6">{display}</p>
          <button
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.reload();
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-2xl bg-[#F27D9E] text-white font-semibold hover:bg-[#D95980] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Recargar aplicación
          </button>
        </div>
      </div>
    );
  }
}
