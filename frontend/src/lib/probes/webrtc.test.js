import { describe, expect, it } from 'vitest'
import { DEFAULT_STUN, activeStunUrl, classifyAddress, parseCandidate, setStunEnabled, setStunUrl } from './webrtc'

describe('classifyAddress', () => {
  it.each([
    ['192.168.1.4', 'private'],
    ['10.2.3.4', 'private'],
    ['172.20.0.1', 'private'],
    ['100.72.1.1', 'cgnat'],
    ['169.254.9.9', 'link-local'],
    ['127.0.0.1', 'loopback'],
    ['203.0.113.7', 'public'],
    ['fe80::1', 'link-local'],
    ['fd12::1', 'private'],
    ['2001:db8::1', 'public'],
    ['4f1c-uuid.local', 'mdns'],
  ])('%s is %s', (addr, scope) => expect(classifyAddress(addr)).toBe(scope))
})

describe('parseCandidate', () => {
  it('parses a server-reflexive candidate', () => {
    const c = parseCandidate('candidate:842163049 1 udp 1677729535 203.0.113.5 54321 typ srflx raddr 0.0.0.0 rport 0 generation 0')
    expect(c).toMatchObject({ type: 'srflx', protocol: 'udp', address: '203.0.113.5', port: 54321, relatedAddress: '0.0.0.0', scope: 'public' })
  })

  it('recognises an mDNS-masked host candidate', () => {
    const c = parseCandidate('candidate:1 1 udp 2122260223 a3b4c5d6.local 41020 typ host generation 0')
    expect(c).toMatchObject({ type: 'host', scope: 'mdns' })
  })
})

describe('STUN opt-in', () => {
  it('sends no STUN request unless the user enabled it', () => {
    expect(activeStunUrl()).toBe('')
    setStunEnabled(true)
    expect(activeStunUrl()).toBe(DEFAULT_STUN)
    setStunUrl('stun:stun.example.org:3478')
    expect(activeStunUrl()).toBe('stun:stun.example.org:3478')
    setStunEnabled(false)
    expect(activeStunUrl()).toBe('')
  })
})
