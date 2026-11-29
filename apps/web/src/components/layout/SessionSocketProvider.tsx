import { useEffect, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { apiUrl } from '../../api';
import { useAuth } from '../../auth';
import { SocketContext } from '../../socket';

export function SessionSocketProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  const userId = user?.id;
  const [session, setSession] = useState<{
    token: string;
    userId: string;
    socket: Socket;
  } | null>(null);
  useEffect(() => {
    if (!token || !userId) return;
    const socket = io(apiUrl(''), {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    setSession({ token, userId, socket });
    return () => {
      socket.disconnect();
    };
  }, [token, userId]);

  return (
    <SocketContext.Provider
      value={
        session && session.token === token && session.userId === userId
          ? session.socket
          : null
      }
    >
      {children}
    </SocketContext.Provider>
  );
}
