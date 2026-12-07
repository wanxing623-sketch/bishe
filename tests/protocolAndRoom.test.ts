import { describe, expect, it } from 'vitest';
import {
  clampControlPacket,
  serializeControlPacket,
  type ControlPacket,
} from '../shared/protocol';
import { RoomManager, type SocketLike } from '../server/roomManager';

class MockSocket implements SocketLike {
  public readyState = 1;
  public bufferedAmount = 0;
  public sent: string[] = [];
  public closedCode?: number;

  send(data: string): void {
    this.sent.push(data);
  }
  close(code?: number): void {
    this.closedCode = code;
    this.readyState = 3;
  }
  lastJson<T = Record<string, unknown>>(): T {
    return JSON.parse(this.sent[this.sent.length - 1]) as T;
  }
}

describe('protocol & RoomManager', () => {
  it('keeps standard 60Hz ControlPacket JSON strictly under 100 bytes and clamps invalid inputs', () => {
    const sample: ControlPacket = {
      steer: -0.654321,
      throttle: 1.0,
      brake: 0.0,
      t: 1719900000123,
    };
    const json = serializeControlPacket(sample);
    expect(Buffer.byteLength(json, 'utf8')).toBeLessThan(80);
    expect(JSON.parse(json)).toEqual({
      steer: -0.654,
      throttle: 1,
      brake: 0,
      t: 1719900000123,
    });

    const clamped = clampControlPacket({
      steer: 99,
      throttle: -3.5,
      brake: Number.NaN,
      t: 1719900000999,
    });
    expect(clamped.steer).toBe(1);
    expect(clamped.throttle).toBe(0);
    expect(clamped.brake).toBe(0);
  });

  it('pairs host and controller via 4-char room code, relays frames, drops stale frames under backpressure, and supports takeover', () => {
    const rm = new RoomManager();
    const host = new MockSocket();
    const phone1 = new MockSocket();
    const phone2 = new MockSocket();

    // Host creates room
    rm.handleMessage(host, JSON.stringify({ type: 'create_room', preferredCode: 'K7M2' }));
    const created = host.lastJson<{ type: string; room: string; hostToken: string }>();
    expect(created.type).toBe('room_created');
    expect(created.room).toBe('K7M2');

    // Controller joins room
    rm.handleMessage(
      phone1,
      JSON.stringify({ type: 'join_room', room: 'k7m2', role: 'controller', deviceLabel: 'iPhone 15' })
    );
    expect(host.lastJson()).toMatchObject({ type: 'paired', peerRole: 'controller', deviceLabel: 'iPhone 15' });
    expect(phone1.lastJson()).toMatchObject({ type: 'paired', peerRole: 'host' });

    // Hot path control forwarding
    host.sent.length = 0;
    rm.handleMessage(
      phone1,
      JSON.stringify({ steer: -0.65, throttle: 1, brake: 0, t: 1719900000123 })
    );
    expect(host.sent.length).toBe(1);
    expect(host.lastJson()).toEqual({ steer: -0.65, throttle: 1, brake: 0, t: 1719900000123 });

    // Backpressure: drop regular control frame, keep sparse action frame
    host.bufferedAmount = 8192;
    rm.handleMessage(
      phone1,
      JSON.stringify({ steer: 0.2, throttle: 0.8, brake: 0, t: 1719900000140 })
    );
    expect(host.sent.length).toBe(1);
    expect(rm.getRoomSnapshot('K7M2')?.droppedControlFrames).toBe(1);

    rm.handleMessage(
      phone1,
      JSON.stringify({ steer: 0, throttle: 0, brake: 0, t: 1719900000156, action: 'reset' })
    );
    expect(host.sent.length).toBe(2);
    host.bufferedAmount = 0;

    // Telemetry back-channel
    phone1.sent.length = 0;
    rm.handleMessage(host, JSON.stringify({ speed: 87, gear: 'D', event: 'collision' }));
    expect(phone1.lastJson()).toEqual({ speed: 87, gear: 'D', event: 'collision' });

    // WebRTC signaling relay
    host.sent.length = 0;
    rm.handleMessage(
      phone1,
      JSON.stringify({ type: 'rtc_signal', signal: { kind: 'offer', data: { sdp: 'mock' } } })
    );
    expect(host.lastJson()).toMatchObject({ type: 'rtc_signal' });

    // Ping/pong RTT echo
    phone1.sent.length = 0;
    rm.handleMessage(phone1, JSON.stringify({ type: 'ping', t: 1234, seq: 7 }), 1239);
    expect(phone1.lastJson()).toEqual({ type: 'pong', t: 1234, seq: 7, serverT: 1239 });

    // New phone scans QR -> replaces old phone smoothly
    rm.handleMessage(
      phone2,
      JSON.stringify({ type: 'join_room', room: 'K7M2', role: 'controller', deviceLabel: 'Pixel 9' })
    );
    expect(phone1.closedCode).toBe(4002);
    expect(host.lastJson()).toMatchObject({ type: 'paired', deviceLabel: 'Pixel 9' });

    // Disconnect notifies host
    rm.handleDisconnect(phone2);
    expect(host.lastJson()).toMatchObject({ type: 'peer_left', peerRole: 'controller' });
  });
});
