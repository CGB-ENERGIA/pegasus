import "./sidebar-city.css";

/** Ruas da arte `cidade.webp`, tiradas da própria cena do login: as luzes correm exatamente sobre elas. */
const STREETS = [
  "M77 489C79 474 86 425 89 399C92 374 96 355 94 336C91 318 76 304 72 290C68 276 65 265 70 254C74 244 92 234 102 226C113 217 127 210 132 202",
  "M183 474C182 460 179 413 178 388C176 364 177 344 172 326C166 308 150 294 145 280C139 267 133 256 136 245C139 235 154 226 163 217",
  "M-28 296C-23 295 -6 294 6 293C17 293 28 292 39 291C50 291 61 290 72 290C83 290 94 289 105 289C116 289 127 289 138 289C149 289 160 289 171 289C182 289 192 289 203 289C214 290 225 290 236 290C247 290 258 291 269 291C279 291 296 291 301 291",
  "M-40 212C-36 212 -24 213 -16 213C-8 213 0 214 8 214C16 214 23 214 31 214C39 214 47 214 55 214C63 213 71 213 79 213C87 212 94 212 102 211C110 211 117 210 125 210C132 209 140 209 147 208C155 208 162 207 169 207C176 206 183 206 190 205C198 205 205 205 212 204C219 204 226 204 233 204C240 204 247 204 254 204C261 204 268 204 275 204C282 204 289 204 296 204"
];

/** A cidade do login no rodapé do menu. Só decoração: some para leitores de tela. */
export function SidebarCity() {
  return (
    <div className="sidebar-city" aria-hidden="true">
      <div className="sidebar-city__scene">
        {STREETS.map((street, index) => (
          <i key={index} data-light={index} style={{ offsetPath: `path("${street}")` }} />
        ))}
      </div>
    </div>
  );
}
