import React, { useEffect, useState } from 'react';
import { ControllerPage } from './pages/ControllerPage';
import { HostDisplayPage } from './pages/HostDisplayPage';

function resolveRoute(): 'host' | 'controller' {
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  const params = new URLSearchParams(window.location.search);
  if (
    path.endsWith('/controller') ||
    path.includes('/controller/') ||
    path.endsWith('/pad') ||
    params.get('mode') === 'controller'
  ) {
    return 'controller';
  }
  return 'host';
}

export const App: React.FC = () => {
  const [route, setRoute] = useState<'host' | 'controller'>(resolveRoute);

  useEffect(() => {
    const onPop = () => setRoute(resolveRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (route === 'controller') {
    return <ControllerPage />;
  }
  return <HostDisplayPage />;
};
