// An array of prefixes, as Twenty writes its api-key and webhook controllers:
// every method is served under EACH prefix.
import { Controller, Get, Post } from '@nestjs/common';

@Controller(['api-keys', 'apiKeys'])
export class AliasController {
  @Get()
  list() {}

  // two prefixes x two paths = four routes
  @Post(['rotate', 'revoke'])
  change() {}
}
