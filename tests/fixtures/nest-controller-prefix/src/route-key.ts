// The shape measured on Immich: one exported string enum names every controller's
// prefix, so no `@Controller(...)` argument in the app is a string literal.
export enum RouteKey {
  Asset = 'assets',
  User = 'users',
  Count = 1,
}

// NOT exported: a named import of it reads a binding the importer cannot see.
enum Hidden {
  Secret = 'secret',
}

export const TEAMS = '/teams';
export const used = Hidden.Secret;
