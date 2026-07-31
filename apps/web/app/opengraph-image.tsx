import {ImageResponse} from 'next/og';

export const alt = '핀투게더 — 친구들과 함께 만드는 여행 계획 지도';
export const size = {width: 1200, height: 630};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: '100%',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 64,
          border: '18px solid #13221D',
          background: '#F7F3E8',
          color: '#13221D',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', gap: 24}}>
          <div
            style={{
              display: 'flex',
              width: 82,
              height: 82,
              alignItems: 'center',
              justifyContent: 'center',
              border: '6px solid #13221D',
              background: '#3558F4',
              boxShadow: '10px 10px 0 #13221D',
            }}
          >
            <div style={{width: 26, height: 26, border: '7px solid #FFFFFF', borderRadius: '50%'}} />
          </div>
          <div style={{fontSize: 32, fontWeight: 900, letterSpacing: '-0.04em'}}>PIN TO GATHER</div>
        </div>

        <div style={{display: 'flex', flexDirection: 'column'}}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              fontSize: 82,
              fontWeight: 900,
              lineHeight: 1.04,
              letterSpacing: '-0.065em',
            }}
          >
            <span>같이 모으고,</span>
            <span>여러 곳을 골라요.</span>
          </div>
          <div style={{display: 'flex', marginTop: 34, gap: 12}}>
            {[
              ['갈 곳', '#FF7043'],
              ['유력 후보', '#FFE36E'],
              ['수집함', '#4BE0B5'],
            ].map(([label, color]) => (
              <div
                key={label}
                style={{
                  display: 'flex',
                  padding: '12px 22px',
                  border: '4px solid #13221D',
                  borderRadius: 10,
                  background: color,
                  fontSize: 22,
                  fontWeight: 800,
                }}
              >
                {label}
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    size,
  );
}
