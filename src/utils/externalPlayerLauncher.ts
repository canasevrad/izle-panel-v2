import { toBase64UrlUtf8 } from './huhuHelpers';
import { isSmartTvBrowser } from './tvEnvironment';

export type ExternalPlayerKind = 'vlc' | 'potplayer' | 'mxplayer' | 'chooser';
export type ClientOsPlatform = 'android' | 'ios' | 'windows' | 'mac' | 'linux' | 'tv';

const AUTO_EXTERNAL_LAUNCH_KEY = 'stream-hub-auto-external-player-v1';
const PREFERRED_EXTERNAL_PLAYER_KEY = 'stream-hub-preferred-external-player-v1';
const WIN_VLC_BRIDGE_INSTALLED_KEY = 'stream-hub-win-vlc-bridge-installed-v1';

const WINDOWS_VLC_INSTALLER_BAT_B64 = 'QGVjaG8gb2ZmDQpzZXRsb2NhbCBFbmFibGVFeHRlbnNpb25zDQp0aXRsZSBJemxlIFBhbmVsIC0gT3RvbWF0aWsgVkxDIEJhc2xhdGljaSBLdXJ1bHVtdQ0KZWNobyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09DQplY2hvICAgSVpMRSBQQU5FTCAtIFNJRklSIElORElSTUVMSSBPVE9NQVRJSyBWTEMgS09QUlVTVSBLVVJVTFVNVQ0KZWNobyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09DQplY2hvLg0Kc2V0ICJUQVJHRVRfRElSPSVMT0NBTEFQUERBVEElXEl6bGVWbGNCcmlkZ2UiDQppZiBub3QgZXhpc3QgIiVUQVJHRVRfRElSJSIgbWtkaXIgIiVUQVJHRVRfRElSJSINCnNldCAiQ1NfQjY0PSVURU1QJVxpemxlX3ZsY19jcy5iNjQiDQpzZXQgIlBTX0I2ND0lVEVNUCVcaXpsZV92bGNfcHMuYjY0Ig0Kc2V0ICJDU19GSUxFPSVUQVJHRVRfRElSJVxJemxlVmxjTGF1bmNoZXIuY3MiDQpzZXQgIlBTX0ZJTEU9JVRBUkdFVF9ESVIlXGl6bGUtdmxjLXJ1bm5lci5wczEiDQpzZXQgIkVYRV9GSUxFPSVUQVJHRVRfRElSJVxJemxlVmxjTGF1bmNoZXIuZXhlIg0KDQppZiBleGlzdCAiJUNTX0I2NCUiIGRlbCAvZiAvcSAiJUNTX0I2NCUiDQo+PiIlQ1NfQjY0JSIgZWNobyBkWE5wYm1jZ1UzbHpkR1Z0T3dwMWMybHVaeUJUZVhOMFpXMHVSR2xoWjI1dmMzUnBZM003Q25WemFXNW5JRk41YzNSbGJTNUpUenNLDQo+PiIlQ1NfQjY0JSIgZWNobyBkWE5wYm1jZ1UzbHpkR1Z0TGxSbGVIUTdDblZ6YVc1bklFMXBZM0p2YzI5bWRDNVhhVzR6TWpzS0NuTjBZWFJwWXlCamJHRnpjeUJKDQo+PiIlQ1NfQjY0JSIgZWNobyBlbXhsVm14alRHRjFibU5vWlhJS2V3b2dJQ0FnYzNSaGRHbGpJSE4wY21sdVp5QkVaV052WkdWQ05qUlZjbXdvYzNSeWFXNW5JR2x1DQo+PiIlQ1NfQjY0JSIgZWNobyBjSFYwS1FvZ0lDQWdld29nSUNBZ0lDQWdJR2xtSUNoemRISnBibWN1U1hOT2RXeHNUM0pGYlhCMGVTaHBibkIxZENrcElISmxkSFZ5DQo+PiIlQ1NfQjY0JSIgZWNobyBiaUFpSWpzS0lDQWdJQ0FnSUNCemRISnBibWNnY3lBOUlHbHVjSFYwTGxSeWFXMG9LUzVTWlhCc1lXTmxLQ2N0Snl3Z0p5c25LUzVTDQo+PiIlQ1NfQjY0JSIgZWNobyBaWEJzWVdObEtDZGZKeXdnSnk4bktUc0tJQ0FnSUNBZ0lDQnBiblFnYlc5a0lEMGdjeTVNWlc1bmRHZ2dKU0EwT3dvZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJR2xtSUNodGIyUWdQVDBnTWlrZ2N5QXJQU0FpUFQwaU93b2dJQ0FnSUNBZ0lHVnNjMlVnYVdZZ0tHMXZaQ0E5UFNBektTQnpJQ3M5DQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0k5SWpzS0lDQWdJQ0FnSUNCMGNua0tJQ0FnSUNBZ0lDQjdDaUFnSUNBZ0lDQWdJQ0FnSUdKNWRHVmJYU0JpZVhSbGN5QTlJRU52DQo+PiIlQ1NfQjY0JSIgZWNobyBiblpsY25RdVJuSnZiVUpoYzJVMk5GTjBjbWx1WnloektUc0tJQ0FnSUNBZ0lDQWdJQ0FnY21WMGRYSnVJRVZ1WTI5a2FXNW5MbFZVDQo+PiIlQ1NfQjY0JSIgZWNobyBSamd1UjJWMFUzUnlhVzVuS0dKNWRHVnpLUzVVY21sdEtDazdDaUFnSUNBZ0lDQWdmUW9nSUNBZ0lDQWdJR05oZEdOb0NpQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnZXdvZ0lDQWdJQ0FnSUNBZ0lDQnlaWFIxY200Z0lpSTdDaUFnSUNBZ0lDQWdmUW9nSUNBZ2ZRb0tJQ0FnSUhOMFlYUnBZeUJ6DQo+PiIlQ1NfQjY0JSIgZWNobyBkSEpwYm1jZ1IyVjBVWFZsY25sUVlYSmhiU2h6ZEhKcGJtY2djbUYzVlhKcExDQnpkSEpwYm1jZ2EyVjVLUW9nSUNBZ2V3b2dJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUdsdWRDQnhTV1I0SUQwZ2NtRjNWWEpwTGtsdVpHVjRUMllvSno4bktUc0tJQ0FnSUNBZ0lDQnBaaUFvY1Vsa2VDQThJREFwDQo+PiIlQ1NfQjY0JSIgZWNobyBJSEpsZEhWeWJpQWlJanNLSUNBZ0lDQWdJQ0J6ZEhKcGJtY2djWFZsY25rZ1BTQnlZWGRWY21rdVUzVmljM1J5YVc1bktIRkpaSGdnDQo+PiIlQ1NfQjY0JSIgZWNobyBLeUF4S1RzS0lDQWdJQ0FnSUNCcGJuUWdhR0Z6YUVsa2VDQTlJSEYxWlhKNUxrbHVaR1Y0VDJZb0p5TW5LVHNLSUNBZ0lDQWdJQ0JwDQo+PiIlQ1NfQjY0JSIgZWNobyBaaUFvYUdGemFFbGtlQ0ErUFNBd0tTQnhkV1Z5ZVNBOUlIRjFaWEo1TGxOMVluTjBjbWx1Wnlnd0xDQm9ZWE5vU1dSNEtUc0tJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNCemRISnBibWRiWFNCd1lYSjBjeUE5SUhGMVpYSjVMbE53YkdsMEtDY21KeWs3Q2lBZ0lDQWdJQ0FnYzNSeWFXNW5JSEJ5DQo+PiIlQ1NfQjY0JSIgZWNobyBaV1pwZUNBOUlHdGxlU0FySUNJOUlqc0tJQ0FnSUNBZ0lDQm1iM0lnS0dsdWRDQnBJRDBnTURzZ2FTQThJSEJoY25SekxreGxibWQwDQo+PiIlQ1NfQjY0JSIgZWNobyBhRHNnYVNzcktRb2dJQ0FnSUNBZ0lIc0tJQ0FnSUNBZ0lDQWdJQ0FnYVdZZ0tIQmhjblJ6VzJsZExsTjBZWEowYzFkcGRHZ29jSEpsDQo+PiIlQ1NfQjY0JSIgZWNobyBabWw0TENCVGRISnBibWREYjIxd1lYSnBjMjl1TGs5eVpHbHVZV3hKWjI1dmNtVkRZWE5sS1NrS0lDQWdJQ0FnSUNBZ0lDQWdld29nDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ2NtVjBkWEp1SUZWeWFTNVZibVZ6WTJGd1pVUmhkR0ZUZEhKcGJtY29jR0Z5ZEhOYmFWMHVVM1ZpDQo+PiIlQ1NfQjY0JSIgZWNobyBjM1J5YVc1bktIQnlaV1pwZUM1TVpXNW5kR2dwS1RzS0lDQWdJQ0FnSUNBZ0lDQWdmUW9nSUNBZ0lDQWdJSDBLSUNBZ0lDQWdJQ0J5DQo+PiIlQ1NfQjY0JSIgZWNobyBaWFIxY200Z0lpSTdDaUFnSUNCOUNnb2dJQ0FnYzNSaGRHbGpJSE4wY21sdVp5QkdhVzVrVW1WblJYaGxLRkpsWjJsemRISjVTMlY1DQo+PiIlQ1NfQjY0JSIgZWNobyBJSEp2YjNRc0lITjBjbWx1WnlCemRXSkxaWGxRWVhSb0xDQnpkSEpwYm1jZ1pYaGxUbUZ0WlNrS0lDQWdJSHNLSUNBZ0lDQWdJQ0IwDQo+PiIlQ1NfQjY0JSIgZWNobyBjbmtLSUNBZ0lDQWdJQ0I3Q2lBZ0lDQWdJQ0FnSUNBZ0lIVnphVzVuSUNoU1pXZHBjM1J5ZVV0bGVTQnlheUE5SUhKdmIzUXVUM0JsDQo+PiIlQ1NfQjY0JSIgZWNobyBibE4xWWt0bGVTaHpkV0pMWlhsUVlYUm9LU2tLSUNBZ0lDQWdJQ0FnSUNBZ2V3b2dJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ2FXWWdLSEpyDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0U5SUc1MWJHd3BDaUFnSUNBZ0lDQWdJQ0FnSUNBZ0lDQjdDaUFnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdJQ0FnYjJKcVpXTjBJR1JwDQo+PiIlQ1NfQjY0JSIgZWNobyBjbVZqZEZaaGJDQTlJSEpyTGtkbGRGWmhiSFZsS0NJaUtUc0tJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdJQ0JwWmlBb1pHbHlaV04wDQo+PiIlQ1NfQjY0JSIgZWNobyBWbUZzSUNFOUlHNTFiR3dwQ2lBZ0lDQWdJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ2V3b2dJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0J6ZEhKcGJtY2djREVnUFNCa2FYSmxZM1JXWVd3dVZHOVRkSEpwYm1jb0tTNVVjbWx0S0NjaUp5azdDaUFnSUNBZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnSUdsbUlDaEdhV3hsTGtWNGFYTjBjeWh3TVNrcElISmxkSFZ5YmlCd01Uc0tJQ0FnSUNBZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQjlDaUFnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdJQ0FnYjJKcVpXTjBJR1JwY2xaaGJDQTlJSEpyTGtkbGRGWmhiSFZsDQo+PiIlQ1NfQjY0JSIgZWNobyBLQ0pKYm5OMFlXeHNSR2x5SWlrN0NpQWdJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdhV1lnS0dScGNsWmhiQ0FoUFNCdWRXeHNLUW9nDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdJSHNLSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdjM1J5YVc1bklIQXlJRDBnDQo+PiIlQ1NfQjY0JSIgZWNobyBVR0YwYUM1RGIyMWlhVzVsS0dScGNsWmhiQzVVYjFOMGNtbHVaeWdwTGxSeWFXMG9KeUluS1N3Z1pYaGxUbUZ0WlNrN0NpQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lDQWdJR2xtSUNoR2FXeGxMa1Y0YVhOMGN5aHdNaWtwSUhKbGRIVnliaUJ3TWpzS0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnSUNCOUNpQWdJQ0FnSUNBZ0lDQWdJQ0FnSUNCOUNpQWdJQ0FnSUNBZ0lDQWdJSDBLSUNBZ0lDQWdJQ0I5DQo+PiIlQ1NfQjY0JSIgZWNobyBDaUFnSUNBZ0lDQWdZMkYwWTJnZ2V5QjlDaUFnSUNBZ0lDQWdjbVYwZFhKdUlDSWlPd29nSUNBZ2ZRb0tJQ0FnSUhOMFlYUnBZeUJ6DQo+PiIlQ1NfQjY0JSIgZWNobyBkSEpwYm1jZ1JtbHVaRlpzWTBWNFpTZ3BDaUFnSUNCN0NpQWdJQ0FnSUNBZ2MzUnlhVzVuVzEwZ2NtVm5TMlY1Y3lBOUlHNWxkeUJ6DQo+PiIlQ1NfQjY0JSIgZWNobyBkSEpwYm1kYlhTQjdDaUFnSUNBZ0lDQWdJQ0FnSUVBaVUwOUdWRmRCVWtWY1ZtbGtaVzlNUVU1Y1ZreERJaXdLSUNBZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnUUNKVFQwWlVWMEZTUlZ4WFQxYzJORE15VG05a1pWeFdhV1JsYjB4QlRseFdURU1pQ2lBZ0lDQWdJQ0FnZlRzS0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0JtYjNJZ0tHbHVkQ0JwSUQwZ01Ec2dhU0E4SUhKbFowdGxlWE11VEdWdVozUm9PeUJwS3lzcENpQWdJQ0FnSUNBZ2V3b2dJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQnpkSEpwYm1jZ2NqRWdQU0JHYVc1a1VtVm5SWGhsS0ZKbFoybHpkSEo1TGt4dlkyRnNUV0ZqYUdsdVpTd2djbVZuDQo+PiIlQ1NfQjY0JSIgZWNobyBTMlY1YzF0cFhTd2dJblpzWXk1bGVHVWlLVHNLSUNBZ0lDQWdJQ0FnSUNBZ2FXWWdLQ0Z6ZEhKcGJtY3VTWE5PZFd4c1QzSkZiWEIwDQo+PiIlQ1NfQjY0JSIgZWNobyBlU2h5TVNrcElISmxkSFZ5YmlCeU1Uc0tJQ0FnSUNBZ0lDQWdJQ0FnYzNSeWFXNW5JSEl5SUQwZ1JtbHVaRkpsWjBWNFpTaFNaV2RwDQo+PiIlQ1NfQjY0JSIgZWNobyBjM1J5ZVM1RGRYSnlaVzUwVlhObGNpd2djbVZuUzJWNWMxdHBYU3dnSW5ac1l5NWxlR1VpS1RzS0lDQWdJQ0FnSUNBZ0lDQWdhV1lnDQo+PiIlQ1NfQjY0JSIgZWNobyBLQ0Z6ZEhKcGJtY3VTWE5PZFd4c1QzSkZiWEIwZVNoeU1pa3BJSEpsZEhWeWJpQnlNanNLSUNBZ0lDQWdJQ0I5Q2dvZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJSE4wY21sdVp5QnNiMk5oYkVGd2NDQTlJRVZ1ZG1seWIyNXRaVzUwTGtkbGRFWnZiR1JsY2xCaGRHZ29SVzUyYVhKdmJtMWxiblF1DQo+PiIlQ1NfQjY0JSIgZWNobyBVM0JsWTJsaGJFWnZiR1JsY2k1TWIyTmhiRUZ3Y0d4cFkyRjBhVzl1UkdGMFlTazdDaUFnSUNBZ0lDQWdjM1J5YVc1bklIVnpaWEpRDQo+PiIlQ1NfQjY0JSIgZWNobyBjbTltSUQwZ1JXNTJhWEp2Ym0xbGJuUXVSMlYwUm05c1pHVnlVR0YwYUNoRmJuWnBjbTl1YldWdWRDNVRjR1ZqYVdGc1JtOXNaR1Z5DQo+PiIlQ1NfQjY0JSIgZWNobyBMbFZ6WlhKUWNtOW1hV3hsS1RzS0lDQWdJQ0FnSUNCemRISnBibWRiWFNCd1lYUm9jeUE5SUc1bGR5QnpkSEpwYm1kYlhTQjdDaUFnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJRUFpUXpwY1VISnZaM0poYlNCR2FXeGxjMXhXYVdSbGIweEJUbHhXVEVOY2RteGpMbVY0WlNJc0NpQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lFQWlRenBjVUhKdlozSmhiU0JHYVd4bGN5QW9lRGcyS1Z4V2FXUmxiMHhCVGx4V1RFTmNkbXhqTG1WNFpTSXNDaUFnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJRkJoZEdndVEyOXRZbWx1WlNoc2IyTmhiRUZ3Y0N3Z1FDSlFjbTluY21GdGMxeFdhV1JsYjB4QlRseFdURU5jDQo+PiIlQ1NfQjY0JSIgZWNobyBkbXhqTG1WNFpTSXBMQW9nSUNBZ0lDQWdJQ0FnSUNCUVlYUm9Ma052YldKcGJtVW9kWE5sY2xCeWIyWXNJRUFpYzJOdmIzQmNZWEJ3DQo+PiIlQ1NfQjY0JSIgZWNobyBjMXgyYkdOY1kzVnljbVZ1ZEZ4MmJHTXVaWGhsSWlrc0NpQWdJQ0FnSUNBZ0lDQWdJRUFpUXpwY1VISnZaM0poYlVSaGRHRmNZMmh2DQo+PiIlQ1NfQjY0JSIgZWNobyBZMjlzWVhSbGVWeHNhV0pjZG14alhIUnZiMnh6WEhac1l5NWxlR1VpQ2lBZ0lDQWdJQ0FnZlRzS0lDQWdJQ0FnSUNCbWIzSWdLR2x1DQo+PiIlQ1NfQjY0JSIgZWNobyBkQ0JwSUQwZ01Ec2dhU0E4SUhCaGRHaHpMa3hsYm1kMGFEc2dhU3NyS1FvZ0lDQWdJQ0FnSUhzS0lDQWdJQ0FnSUNBZ0lDQWdhV1lnDQo+PiIlQ1NfQjY0JSIgZWNobyBLRVpwYkdVdVJYaHBjM1J6S0hCaGRHaHpXMmxkS1NrZ2NtVjBkWEp1SUhCaGRHaHpXMmxkT3dvZ0lDQWdJQ0FnSUgwS0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0J5WlhSMWNtNGdJaUk3Q2lBZ0lDQjlDZ29nSUNBZ2MzUmhkR2xqSUhOMGNtbHVaeUJHYVc1a1VHOTBVR3hoZVdWeVJYaGxLQ2tLDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUhzS0lDQWdJQ0FnSUNCemRISnBibWRiWFNCd1lYUm9jeUE5SUc1bGR5QnpkSEpwYm1kYlhTQjdDaUFnSUNBZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJRUFpUXpwY1VISnZaM0poYlNCR2FXeGxjMXhFUVZWTlhGQnZkRkJzWVhsbGNseFFiM1JRYkdGNVpYSk5hVzVwTmpRdVpYaGxJaXdLDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnUUNKRE9seFFjbTluY21GdElFWnBiR1Z6WEVSQlZVMWNVRzkwVUd4aGVXVnlYRkJ2ZEZCc1lYbGxjazFwDQo+PiIlQ1NfQjY0JSIgZWNobyBibWt1WlhobElpd0tJQ0FnSUNBZ0lDQWdJQ0FnUUNKRE9seFFjbTluY21GdElFWnBiR1Z6SUNoNE9EWXBYRVJCVlUxY1VHOTBVR3hoDQo+PiIlQ1NfQjY0JSIgZWNobyBlV1Z5WEZCdmRGQnNZWGxsY2sxcGJta3VaWGhsSWdvZ0lDQWdJQ0FnSUgwN0NpQWdJQ0FnSUNBZ1ptOXlJQ2hwYm5RZ2FTQTlJREE3DQo+PiIlQ1NfQjY0JSIgZWNobyBJR2tnUENCd1lYUm9jeTVNWlc1bmRHZzdJR2tyS3lrS0lDQWdJQ0FnSUNCN0NpQWdJQ0FnSUNBZ0lDQWdJR2xtSUNoR2FXeGxMa1Y0DQo+PiIlQ1NfQjY0JSIgZWNobyBhWE4wY3lod1lYUm9jMXRwWFNrcElISmxkSFZ5YmlCd1lYUm9jMXRwWFRzS0lDQWdJQ0FnSUNCOUNpQWdJQ0FnSUNBZ2NtVjBkWEp1DQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0lpT3dvZ0lDQWdmUW9LSUNBZ0lITjBZWFJwWXlCemRISnBibWNnVTJGbVpWRjFiM1JsS0hOMGNtbHVaeUIyWVd3cENpQWdJQ0I3DQo+PiIlQ1NfQjY0JSIgZWNobyBDaUFnSUNBZ0lDQWdjM1J5YVc1bklHTnNaV0Z1SUQwZ2RtRnNMbEpsY0d4aFkyVW9JbHh5SWl3Z0lpQWlLUzVTWlhCc1lXTmxLQ0pjDQo+PiIlQ1NfQjY0JSIgZWNobyBiaUlzSUNJZ0lpa3VVbVZ3YkdGalpTZ2lYQ0lpTENBaUp5SXBMbEpsY0d4aFkyVW9JbHhjSWl3Z0lpOGlLVHNLSUNBZ0lDQWdJQ0J5DQo+PiIlQ1NfQjY0JSIgZWNobyBaWFIxY200Z0lsd2lJaUFySUdOc1pXRnVJQ3NnSWx3aUlqc0tJQ0FnSUgwS0NpQWdJQ0JiVTFSQlZHaHlaV0ZrWFFvZ0lDQWdjM1JoDQo+PiIlQ1NfQjY0JSIgZWNobyBkR2xqSUhadmFXUWdUV0ZwYmloemRISnBibWRiWFNCaGNtZHpLUW9nSUNBZ2V3b2dJQ0FnSUNBZ0lHbG1JQ2hoY21keklEMDlJRzUxDQo+PiIlQ1NfQjY0JSIgZWNobyBiR3dnZkh3Z1lYSm5jeTVNWlc1bmRHZ2dQVDBnTUNrZ2NtVjBkWEp1T3dvZ0lDQWdJQ0FnSUhOMGNtbHVaeUJ5WVhjZ1BTQmhjbWR6DQo+PiIlQ1NfQjY0JSIgZWNobyBXekJkSUQ4L0lDSWlPd29LSUNBZ0lDQWdJQ0J6ZEhKcGJtY2djM1J5WldGdFZYSnNJRDBnUkdWamIyUmxRalkwVlhKc0tFZGxkRkYxDQo+PiIlQ1NfQjY0JSIgZWNobyBaWEo1VUdGeVlXMG9jbUYzTENBaWRTSXBLVHNLSUNBZ0lDQWdJQ0J6ZEhKcGJtY2dkR2wwYkdVZ1BTQkVaV052WkdWQ05qUlZjbXdvDQo+PiIlQ1NfQjY0JSIgZWNobyBSMlYwVVhWbGNubFFZWEpoYlNoeVlYY3NJQ0owSWlrcE93b2dJQ0FnSUNBZ0lITjBjbWx1WnlCeVpXWmxjbVZ5SUQwZ1JHVmpiMlJsDQo+PiIlQ1NfQjY0JSIgZWNobyBRalkwVlhKc0tFZGxkRkYxWlhKNVVHRnlZVzBvY21GM0xDQWljaUlwS1RzS0NpQWdJQ0FnSUNBZ2FXWWdLSE4wY21sdVp5NUpjMDUxDQo+PiIlQ1NfQjY0JSIgZWNobyBiR3hQY2tWdGNIUjVLSE4wY21WaGJWVnliQ2twQ2lBZ0lDQWdJQ0FnZXdvZ0lDQWdJQ0FnSUNBZ0lDQnpkSEpwYm1jZ2MzUnlhWEJ3DQo+PiIlQ1NfQjY0JSIgZWNobyBaV1FnUFNCeVlYYzdDaUFnSUNBZ0lDQWdJQ0FnSUdsbUlDaHpkSEpwY0hCbFpDNVRkR0Z5ZEhOWGFYUm9LQ0pwZW14bGRteGpPaTh2DQo+PiIlQ1NfQjY0JSIgZWNobyBJaXdnVTNSeWFXNW5RMjl0Y0dGeWFYTnZiaTVQY21ScGJtRnNTV2R1YjNKbFEyRnpaU2twQ2lBZ0lDQWdJQ0FnSUNBZ0lIc0tJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnSUhOMGNtbHdjR1ZrSUQwZ2MzUnlhWEJ3WldRdVUzVmljM1J5YVc1bktDSnBlbXhsZG14ak9pOHZJaTVNDQo+PiIlQ1NfQjY0JSIgZWNobyBaVzVuZEdncExsUnlhVzFUZEdGeWRDZ25MeWNwT3dvZ0lDQWdJQ0FnSUNBZ0lDQjlDaUFnSUNBZ0lDQWdJQ0FnSUdsbUlDaHpkSEpwDQo+PiIlQ1NfQjY0JSIgZWNobyBjSEJsWkM1VGRHRnlkSE5YYVhSb0tDSm9kSFJ3T2k4dklpd2dVM1J5YVc1blEyOXRjR0Z5YVhOdmJpNVBjbVJwYm1Gc1NXZHViM0psDQo+PiIlQ1NfQjY0JSIgZWNobyBRMkZ6WlNrZ2ZId0tJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lITjBjbWx3Y0dWa0xsTjBZWEowYzFkcGRHZ29JbWgwZEhCek9pOHZJaXdnDQo+PiIlQ1NfQjY0JSIgZWNobyBVM1J5YVc1blEyOXRjR0Z5YVhOdmJpNVBjbVJwYm1Gc1NXZHViM0psUTJGelpTa3BDaUFnSUNBZ0lDQWdJQ0FnSUhzS0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJSE4wY21WaGJWVnliQ0E5SUhOMGNtbHdjR1ZrT3dvZ0lDQWdJQ0FnSUNBZ0lDQjlDaUFnSUNBZ0lDQWdmUW9LDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQnBaaUFvYzNSeWFXNW5Ma2x6VG5Wc2JFOXlSVzF3ZEhrb2MzUnlaV0Z0VlhKc0tTa2djbVYwZFhKdU93b2dJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUdsbUlDZ2hjM1J5WldGdFZYSnNMbE4wWVhKMGMxZHBkR2dvSW1oMGRIQTZMeThpTENCVGRISnBibWREYjIxd1lYSnBjMjl1DQo+PiIlQ1NfQjY0JSIgZWNobyBMazl5WkdsdVlXeEpaMjV2Y21WRFlYTmxLU0FtSmdvZ0lDQWdJQ0FnSUNBZ0lDQWhjM1J5WldGdFZYSnNMbE4wWVhKMGMxZHBkR2dvDQo+PiIlQ1NfQjY0JSIgZWNobyBJbWgwZEhCek9pOHZJaXdnVTNSeWFXNW5RMjl0Y0dGeWFYTnZiaTVQY21ScGJtRnNTV2R1YjNKbFEyRnpaU2tnSmlZS0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lYTjBjbVZoYlZWeWJDNVRkR0Z5ZEhOWGFYUm9LQ0p5ZEhOd09pOHZJaXdnVTNSeWFXNW5RMjl0Y0dGeWFYTnZiaTVQDQo+PiIlQ1NfQjY0JSIgZWNobyBjbVJwYm1Gc1NXZHViM0psUTJGelpTa2dKaVlLSUNBZ0lDQWdJQ0FnSUNBZ0lYTjBjbVZoYlZWeWJDNVRkR0Z5ZEhOWGFYUm9LQ0p5DQo+PiIlQ1NfQjY0JSIgZWNobyBkRzF3T2k4dklpd2dVM1J5YVc1blEyOXRjR0Z5YVhOdmJpNVBjbVJwYm1Gc1NXZHViM0psUTJGelpTa2dKaVlLSUNBZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSVhOMGNtVmhiVlZ5YkM1VGRHRnlkSE5YYVhSb0tDSnRiWE02THk4aUxDQlRkSEpwYm1kRGIyMXdZWEpwYzI5dUxrOXlaR2x1DQo+PiIlQ1NfQjY0JSIgZWNobyBZV3hKWjI1dmNtVkRZWE5sS1NrS0lDQWdJQ0FnSUNCN0NpQWdJQ0FnSUNBZ0lDQWdJSEpsZEhWeWJqc0tJQ0FnSUNBZ0lDQjlDZ29nDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lITjBjbWx1WnlCellXWmxWWEpzSUQwZ2MzUnlaV0Z0VlhKc0xsSmxjR3hoWTJVb0lseHlJaXdnSWlJcExsSmxjR3hoDQo+PiIlQ1NfQjY0JSIgZWNobyBZMlVvSWx4dUlpd2dJaUlwTGxKbGNHeGhZMlVvSWx3aUlpd2dJaVV5TWlJcE93b0tJQ0FnSUNBZ0lDQnpkSEpwYm1jZ2RteGpSWGhsDQo+PiIlQ1NfQjY0JSIgZWNobyBJRDBnUm1sdVpGWnNZMFY0WlNncE93b2dJQ0FnSUNBZ0lHbG1JQ2doYzNSeWFXNW5Ma2x6VG5Wc2JFOXlSVzF3ZEhrb2RteGpSWGhsDQo+PiIlQ1NfQjY0JSIgZWNobyBLU2tLSUNBZ0lDQWdJQ0I3Q2lBZ0lDQWdJQ0FnSUNBZ0lGTjBjbWx1WjBKMWFXeGtaWElnYzJJZ1BTQnVaWGNnVTNSeWFXNW5RblZwDQo+PiIlQ1NfQjY0JSIgZWNobyBiR1JsY2lncE93b2dJQ0FnSUNBZ0lDQWdJQ0J6WWk1QmNIQmxibVFvSWkwdGIyNWxMV2x1YzNSaGJtTmxJQzB0Ym04dGNHeGhlV3hwDQo+PiIlQ1NfQjY0JSIgZWNobyBjM1F0Wlc1eGRXVjFaU0FpS1RzS0lDQWdJQ0FnSUNBZ0lDQWdhV1lnS0NGemRISnBibWN1U1hOT2RXeHNUM0pGYlhCMGVTaDBhWFJzDQo+PiIlQ1NfQjY0JSIgZWNobyBaU2twQ2lBZ0lDQWdJQ0FnSUNBZ0lIc0tJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ0lITmlMa0Z3Y0dWdVpDZ2lMUzF0WlhSaExYUnBkR3hsDQo+PiIlQ1NfQjY0JSIgZWNobyBQU0lwTGtGd2NHVnVaQ2hUWVdabFVYVnZkR1VvZEdsMGJHVXBLUzVCY0hCbGJtUW9JaUFpS1RzS0lDQWdJQ0FnSUNBZ0lDQWdmUW9nDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0J6WWk1QmNIQmxibVFvSWx3aUlpa3VRWEJ3Wlc1a0tITmhabVZWY213cExrRndjR1Z1WkNnaVhDSWlLVHNLDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdJQ0FnYVdZZ0tDRnpkSEpwYm1jdVNYTk9kV3hzVDNKRmJYQjBlU2h5WldabGNtVnlLU0FtSmdvZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdLSEpsWm1WeVpYSXVVM1JoY25SelYybDBhQ2dpYUhSMGNEb3ZMeUlzSUZOMGNtbHVaME52YlhCaGNtbHpiMjR1DQo+PiIlQ1NfQjY0JSIgZWNobyBUM0prYVc1aGJFbG5ibTl5WlVOaGMyVXBJSHg4Q2lBZ0lDQWdJQ0FnSUNBZ0lDQWdJQ0FnY21WbVpYSmxjaTVUZEdGeWRITlhhWFJvDQo+PiIlQ1NfQjY0JSIgZWNobyBLQ0pvZEhSd2N6b3ZMeUlzSUZOMGNtbHVaME52YlhCaGNtbHpiMjR1VDNKa2FXNWhiRWxuYm05eVpVTmhjMlVwS1NrS0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ2V3b2dJQ0FnSUNBZ0lDQWdJQ0FnSUNBZ2MzUnlhVzVuSUhOaFptVlNaV1lnUFNCeVpXWmxjbVZ5TGxKbGNHeGhZMlVvDQo+PiIlQ1NfQjY0JSIgZWNobyBJbHh5SWl3Z0lpSXBMbEpsY0d4aFkyVW9JbHh1SWl3Z0lpSXBMbEpsY0d4aFkyVW9JbHdpSWl3Z0lpVXlNaUlwT3dvZ0lDQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnSUNBZ0lDQWdjMkl1UVhCd1pXNWtLQ0lnWENJNmFIUjBjQzF5WldabGNuSmxjajBpS1M1QmNIQmxibVFvYzJGbVpWSmxaaWt1DQo+PiIlQ1NfQjY0JSIgZWNobyBRWEJ3Wlc1a0tDSmNJaUlwT3dvZ0lDQWdJQ0FnSUNBZ0lDQjlDaUFnSUNBZ0lDQWdJQ0FnSUhOaUxrRndjR1Z1WkNnaUlEcHVaWFIzDQo+PiIlQ1NfQjY0JSIgZWNobyBiM0pyTFdOaFkyaHBibWM5TVRVd01DSXBPd29LSUNBZ0lDQWdJQ0FnSUNBZ1VISnZZMlZ6YzFOMFlYSjBTVzVtYnlCd2Mya2dQU0J1DQo+PiIlQ1NfQjY0JSIgZWNobyBaWGNnVUhKdlkyVnpjMU4wWVhKMFNXNW1ieWdwT3dvZ0lDQWdJQ0FnSUNBZ0lDQndjMmt1Um1sc1pVNWhiV1VnUFNCMmJHTkZlR1U3DQo+PiIlQ1NfQjY0JSIgZWNobyBDaUFnSUNBZ0lDQWdJQ0FnSUhCemFTNUJjbWQxYldWdWRITWdQU0J6WWk1VWIxTjBjbWx1WnlncE93b2dJQ0FnSUNBZ0lDQWdJQ0J3DQo+PiIlQ1NfQjY0JSIgZWNobyBjMmt1VlhObFUyaGxiR3hGZUdWamRYUmxJRDBnWm1Gc2MyVTdDaUFnSUNBZ0lDQWdJQ0FnSUhSeWVTQjdJRkJ5YjJObGMzTXVVM1JoDQo+PiIlQ1NfQjY0JSIgZWNobyBjblFvY0hOcEtUc2dmU0JqWVhSamFDQjdJSDBLSUNBZ0lDQWdJQ0FnSUNBZ2NtVjBkWEp1T3dvZ0lDQWdJQ0FnSUgwS0NpQWdJQ0FnDQo+PiIlQ1NfQjY0JSIgZWNobyBJQ0FnYzNSeWFXNW5JSEJ2ZEVWNFpTQTlJRVpwYm1SUWIzUlFiR0Y1WlhKRmVHVW9LVHNLSUNBZ0lDQWdJQ0JwWmlBb0lYTjBjbWx1DQo+PiIlQ1NfQjY0JSIgZWNobyBaeTVKYzA1MWJHeFBja1Z0Y0hSNUtIQnZkRVY0WlNrcENpQWdJQ0FnSUNBZ2V3b2dJQ0FnSUNBZ0lDQWdJQ0JRY205alpYTnpVM1JoDQo+PiIlQ1NfQjY0JSIgZWNobyBjblJKYm1adklIQnphVkJ2ZENBOUlHNWxkeUJRY205alpYTnpVM1JoY25SSmJtWnZLQ2s3Q2lBZ0lDQWdJQ0FnSUNBZ0lIQnphVkJ2DQo+PiIlQ1NfQjY0JSIgZWNobyBkQzVHYVd4bFRtRnRaU0E5SUhCdmRFVjRaVHNLSUNBZ0lDQWdJQ0FnSUNBZ2NITnBVRzkwTGtGeVozVnRaVzUwY3lBOUlDSmNJaUlnDQo+PiIlQ1NfQjY0JSIgZWNobyBLeUJ6WVdabFZYSnNJQ3NnSWx3aUlqc0tJQ0FnSUNBZ0lDQWdJQ0FnY0hOcFVHOTBMbFZ6WlZOb1pXeHNSWGhsWTNWMFpTQTlJR1poDQo+PiIlQ1NfQjY0JSIgZWNobyBiSE5sT3dvZ0lDQWdJQ0FnSUNBZ0lDQjBjbmtnZXlCUWNtOWpaWE56TGxOMFlYSjBLSEJ6YVZCdmRDazdJSDBnWTJGMFkyZ2dleUI5DQo+PiIlQ1NfQjY0JSIgZWNobyBDaUFnSUNBZ0lDQWdmUW9nSUNBZ2ZRcDlDZz09DQpjZXJ0dXRpbCAtZiAtZGVjb2RlICIlQ1NfQjY0JSIgIiVDU19GSUxFJSIgPm51bCAyPiYxDQpkZWwgL2YgL3EgIiVDU19CNjQlIiA+bnVsIDI+JjENCg0KaWYgZXhpc3QgIiVQU19CNjQlIiBkZWwgL2YgL3EgIiVQU19CNjQlIg0KPj4iJVBTX0I2NCUiIGVjaG8gY0dGeVlXMG9XM04wY21sdVoxMGtVbUYzVlhKcElEMGdJaUlwQ21sbUlDZ3RibTkwSUNSU1lYZFZjbWtwSUhzZ1pYaHBkQ0F3SUgwSw0KPj4iJVBTX0I2NCUiIGVjaG8gWm5WdVkzUnBiMjRnUkdWamIyUmxMVUkyTkZWeWJDaGJjM1J5YVc1blhTUnpLU0I3Q2lBZ2FXWWdLQzF1YjNRZ0pITXBJSHNnY21WMA0KPj4iJVBTX0I2NCUiIGVjaG8gZFhKdUlDSWlJSDBLSUNBa1lpQTlJQ1J6TGxSeWFXMG9LUzVTWlhCc1lXTmxLQ2N0Snl3Z0p5c25LUzVTWlhCc1lXTmxLQ2RmSnl3Zw0KPj4iJVBTX0I2NCUiIGVjaG8gSnk4bktRb2dJSE4zYVhSamFDQW9KR0l1VEdWdVozUm9JQ1VnTkNrZ2V3b2dJQ0FnTWlCN0lDUmlJQ3M5SUNJOVBTSWdmUW9nSUNBZw0KPj4iJVBTX0I2NCUiIGVjaG8gTXlCN0lDUmlJQ3M5SUNJOUlpQjlDaUFnZlFvZ0lIUnllU0I3SUhKbGRIVnliaUJiVTNsemRHVnRMbFJsZUhRdVJXNWpiMlJwYm1kZA0KPj4iJVBTX0I2NCUiIGVjaG8gT2pwVlZFWTRMa2RsZEZOMGNtbHVaeWhiVTNsemRHVnRMa052Ym5abGNuUmRPanBHY205dFFtRnpaVFkwVTNSeWFXNW5LQ1JpS1NrdQ0KPj4iJVBTX0I2NCUiIGVjaG8gVkhKcGJTZ3BJSDBLSUNCallYUmphQ0I3SUhKbGRIVnliaUFpSWlCOUNuMEtKSFVnUFNBaUlnb2tkQ0E5SUNJaUNpUnlJRDBnSWlJSw0KPj4iJVBTX0I2NCUiIGVjaG8gYVdZZ0tDUlNZWGRWY21rZ0xXMWhkR05vSUNkYlB5WmRkVDBvVzE0bUkxMHJLU2NwSUhzZ0pIVWdQU0JFWldOdlpHVXRRalkwVlhKcw0KPj4iJVBTX0I2NCUiIGVjaG8gSUNSTllYUmphR1Z6V3pGZElIMEthV1lnS0NSU1lYZFZjbWtnTFcxaGRHTm9JQ2RiUHlaZGREMG9XMTRtSTEwcktTY3BJSHNnSkhRZw0KPj4iJVBTX0I2NCUiIGVjaG8gUFNCRVpXTnZaR1V0UWpZMFZYSnNJQ1JOWVhSamFHVnpXekZkSUgwS2FXWWdLQ1JTWVhkVmNta2dMVzFoZEdOb0lDZGJQeVpkY2owbw0KPj4iJVBTX0I2NCUiIGVjaG8gVzE0bUkxMHJLU2NwSUhzZ0pISWdQU0JFWldOdlpHVXRRalkwVlhKc0lDUk5ZWFJqYUdWeld6RmRJSDBLYVdZZ0tDMXViM1FnSkhVZw0KPj4iJVBTX0I2NCUiIGVjaG8gTFc5eUlDZ2tkU0F0Ym05MGJXRjBZMmdnSjE0b2FIUjBjSE0vZkhKMGMzQjhjblJ0Y0h4dGJYTXBPaTh2SnlrcElIc2daWGhwZENBdw0KPj4iJVBTX0I2NCUiIGVjaG8gSUgwS0pHTmhibVJwWkdGMFpYTWdQU0JBS0FvZ0lDSWtaVzUyT2xCeWIyZHlZVzFHYVd4bGMxeFdhV1JsYjB4QlRseFdURU5jZG14ag0KPj4iJVBTX0I2NCUiIGVjaG8gTG1WNFpTSXNDaUFnSWlSN1pXNTJPbEJ5YjJkeVlXMUdhV3hsY3loNE9EWXBmVnhXYVdSbGIweEJUbHhXVEVOY2RteGpMbVY0WlNJcw0KPj4iJVBTX0I2NCUiIGVjaG8gQ2lBZ0lpUmxiblk2VEU5RFFVeEJVRkJFUVZSQlhGQnliMmR5WVcxelhGWnBaR1Z2VEVGT1hGWk1RMXgyYkdNdVpYaGxJZ29wQ2lSMg0KPj4iJVBTX0I2NCUiIGVjaG8gYkdNZ1BTQWtZMkZ1Wkdsa1lYUmxjeUI4SUZkb1pYSmxMVTlpYW1WamRDQjdJQ1JmSUMxaGJtUWdLRlJsYzNRdFVHRjBhQ0FrWHlrZw0KPj4iJVBTX0I2NCUiIGVjaG8gZlNCOElGTmxiR1ZqZEMxUFltcGxZM1FnTFVacGNuTjBJREVLYVdZZ0tDMXViM1FnSkhac1l5a2dleUJsZUdsMElEQWdmUW9rWVhKbg0KPj4iJVBTX0I2NCUiIGVjaG8gVEdsemRDQTlJRUFvSWkwdGIyNWxMV2x1YzNSaGJtTmxJaXdnSWkwdGJtOHRjR3hoZVd4cGMzUXRaVzV4ZFdWMVpTSXBDbWxtSUNnaw0KPj4iJVBTX0I2NCUiIGVjaG8gZENrZ2V3b2dJQ1JqYkdWaGJsUWdQU0FrZEM1U1pYQnNZV05sS0NjaUp5d2dJaWNpS1M1U1pYQnNZV05sS0NKZ2NpSXNJQ0lnSWlrdQ0KPj4iJVBTX0I2NCUiIGVjaG8gVW1Wd2JHRmpaU2dpWUc0aUxDQWlJQ0lwQ2lBZ0pHRnlaMHhwYzNRZ0t6MGdJaTB0YldWMFlTMTBhWFJzWlQxZ0lpUmpiR1ZoYmxSZw0KPj4iJVBTX0I2NCUiIGVjaG8gSWlJS2ZRb2tjMkZtWlZVZ1BTQWtkUzVTWlhCc1lXTmxLQ2NpSnl3Z0p5VXlNaWNwQ2lSaGNtZE1hWE4wSUNzOUlDSmdJaVJ6WVdabA0KPj4iJVBTX0I2NCUiIGVjaG8gVldBaUlncHBaaUFvSkhJZ0xXRnVaQ0FvSkhJZ0xXMWhkR05vSUNkZWFIUjBjSE0vT2k4dkp5a3BJSHNLSUNBa2MyRm1aVklnUFNBaw0KPj4iJVBTX0I2NCUiIGVjaG8gY2k1U1pYQnNZV05sS0NjaUp5d2dKeVV5TWljcENpQWdKR0Z5WjB4cGMzUWdLejBnSW1BaU9taDBkSEF0Y21WbVpYSnlaWEk5SkhOaA0KPj4iJVBTX0I2NCUiIGVjaG8gWm1WU1lDSWlDbjBLSkdGeVoweHBjM1FnS3owZ0lqcHVaWFIzYjNKckxXTmhZMmhwYm1jOU1UVXdNQ0lLVTNSaGNuUXRVSEp2WTJWeg0KPj4iJVBTX0I2NCUiIGVjaG8gY3lBdFJtbHNaVkJoZEdnZ0pIWnNZeUF0UVhKbmRXMWxiblJNYVhOMElDZ2tZWEpuVEdsemRDQXRhbTlwYmlBaUlDSXBDZz09DQpjZXJ0dXRpbCAtZiAtZGVjb2RlICIlUFNfQjY0JSIgIiVQU19GSUxFJSIgPm51bCAyPiYxDQpkZWwgL2YgL3EgIiVQU19CNjQlIiA+bnVsIDI+JjENCg0Kc2V0ICJDU0NfUEFUSD0iDQppZiBleGlzdCAiJVN5c3RlbVJvb3QlXE1pY3Jvc29mdC5ORVRcRnJhbWV3b3JrNjRcdjQuMC4zMDMxOVxjc2MuZXhlIiBzZXQgIkNTQ19QQVRIPSVTeXN0ZW1Sb290JVxNaWNyb3NvZnQuTkVUXEZyYW1ld29yazY0XHY0LjAuMzAzMTlcY3NjLmV4ZSINCmlmIG5vdCBkZWZpbmVkIENTQ19QQVRIIGlmIGV4aXN0ICIlU3lzdGVtUm9vdCVcTWljcm9zb2Z0Lk5FVFxGcmFtZXdvcmtcdjQuMC4zMDMxOVxjc2MuZXhlIiBzZXQgIkNTQ19QQVRIPSVTeXN0ZW1Sb290JVxNaWNyb3NvZnQuTkVUXEZyYW1ld29ya1x2NC4wLjMwMzE5XGNzYy5leGUiDQoNCmlmIGV4aXN0ICIlRVhFX0ZJTEUlIiBkZWwgL2YgL3EgIiVFWEVfRklMRSUiID5udWwgMj4mMQ0KaWYgZGVmaW5lZCBDU0NfUEFUSCAoDQogIGVjaG8gWzEvMl0gWWVyZWwgZ2l6bGkgVkxDIGJhc2xhdGljaSBkZXJsZW5peW9yIChrb25zb2wgcGVuY2VyZXNpIGFjbWF6KS4uLg0KICAiJUNTQ19QQVRIJSIgL25vbG9nbyAvb3B0aW1pemUrIC90YXJnZXQ6d2luZXhlIC9vdXQ6IiVFWEVfRklMRSUiICIlQ1NfRklMRSUiID5udWwgMj4mMQ0KKQ0KDQplY2hvIFsyLzJdIFdpbmRvd3MgaXpsZXZsYzovLyBwcm90b2tvbHUga3VsbGFuaWNpIGhlc2FiaW5hIGtheWRlZGlsaXlvci4uLg0KcmVnIGFkZCAiSEtDVVxTb2Z0d2FyZVxDbGFzc2VzXGl6bGV2bGMiIC92ZSAvdCBSRUdfU1ogL2QgIlVSTDpJemxlIFBhbmVsIFZMQyBMYXVuY2hlciIgL2YgPm51bA0KcmVnIGFkZCAiSEtDVVxTb2Z0d2FyZVxDbGFzc2VzXGl6bGV2bGMiIC92ICJVUkwgUHJvdG9jb2wiIC90IFJFR19TWiAvZCAiIiAvZiA+bnVsDQppZiBleGlzdCAiJUVYRV9GSUxFJSIgKA0KICByZWcgYWRkICJIS0NVXFNvZnR3YXJlXENsYXNzZXNcaXpsZXZsY1xEZWZhdWx0SWNvbiIgL3ZlIC90IFJFR19TWiAvZCAiXCIlRVhFX0ZJTEUlXCIsMCIgL2YgPm51bA0KICByZWcgYWRkICJIS0NVXFNvZnR3YXJlXENsYXNzZXNcaXpsZXZsY1xzaGVsbFxvcGVuXGNvbW1hbmQiIC92ZSAvdCBSRUdfU1ogL2QgIlwiJUVYRV9GSUxFJVwiIFwiJSUxXCIiIC9mID5udWwNCikgZWxzZSAoDQogIHJlZyBhZGQgIkhLQ1VcU29mdHdhcmVcQ2xhc3Nlc1xpemxldmxjXHNoZWxsXG9wZW5cY29tbWFuZCIgL3ZlIC90IFJFR19TWiAvZCAicG93ZXJzaGVsbC5leGUgLU5vUHJvZmlsZSAtRXhlY3V0aW9uUG9saWN5IEJ5cGFzcyAtV2luZG93U3R5bGUgSGlkZGVuIC1GaWxlIFwiJVBTX0ZJTEUlXCIgXCIlJTFcIiIgL2YgPm51bA0KKQ0KDQplY2hvLg0KZWNobyBbQkFTQVJJTEldIEl6bGUgUGFuZWwgT3RvbWF0aWsgVkxDIEtvcHJ1c3Uga3VydWxkdSENCmVjaG8gIC0gQXJ0aWsgLm0zdSBkb3N5YXNpIGluZGlybWVkZW4gVkxDIGRvZ3J1ZGFuIHZlIHRlayBwZW5jZXJlZGUgYWNpbGlyLg0KZWNobyAgLSBDaHJvbWUgaWxrIHNlZmVyZGUgc29yYXJzYSAnSGVyIHphbWFuIGl6aW4gdmVyJyBrdXR1c3VudSBpc2FyZXRsZXlpcCAnQWMnIGRleWluLg0KZWNoby4NCnBhdXNlDQo=';

export function detectClientOsPlatform(): ClientOsPlatform {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'windows';
  if (isSmartTvBrowser()) return 'tv';

  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';

  if (/Android/i.test(ua)) return 'android';
  if (
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Mac/i.test(platform) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1)
  ) {
    return 'ios';
  }
  if (/Win/i.test(platform) || /Windows/i.test(ua)) return 'windows';
  if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) return 'mac';
  return 'linux';
}

export function getAutoExternalLaunchEnabled(): boolean {
  const os = detectClientOsPlatform();
  if (os === 'tv') return false;
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(AUTO_EXTERNAL_LAUNCH_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
    return true;
  } catch {
    return true;
  }
}

export function setAutoExternalLaunchEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUTO_EXTERNAL_LAUNCH_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function getPreferredExternalPlayer(): ExternalPlayerKind {
  const os = detectClientOsPlatform();
  if (typeof window === 'undefined') return 'vlc';
  try {
    const saved = localStorage.getItem(PREFERRED_EXTERNAL_PLAYER_KEY) as ExternalPlayerKind | null;
    if (os === 'android') {
      if (saved === 'vlc' || saved === 'mxplayer' || saved === 'chooser') return saved;
      return 'vlc';
    }
    if (os === 'windows') {
      if (saved === 'vlc' || saved === 'potplayer') return saved;
      return 'vlc';
    }
    return 'vlc';
  } catch {
    return 'vlc';
  }
}

export function setPreferredExternalPlayer(kind: ExternalPlayerKind): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREFERRED_EXTERNAL_PLAYER_KEY, kind);
  } catch {
    // Ignore storage errors
  }
}

export function isWindowsVlcBridgeMarkedInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(WIN_VLC_BRIDGE_INSTALLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setWindowsVlcBridgeMarkedInstalled(installed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (installed) {
      localStorage.setItem(WIN_VLC_BRIDGE_INSTALLED_KEY, 'true');
    } else {
      localStorage.removeItem(WIN_VLC_BRIDGE_INSTALLED_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getExternalPlayerShortActionLabel(
  kind: ExternalPlayerKind,
  os: ClientOsPlatform,
): string {
  if (os === 'windows' && kind === 'potplayer') return "🟡 PotPlayer'da Ac";
  if (os === 'android' && kind === 'mxplayer') return "🔵 MX Player'da Ac";
  if (os === 'android' && kind === 'chooser') return '📱 Uygulama Sec';
  if (os === 'android' || os === 'ios') return "🟠 VLC'de Ac";
  return "🟠 VLC'de Ac";
}

export function getExternalPlayerDisplayName(
  kind: ExternalPlayerKind,
  os: ClientOsPlatform,
): string {
  if (os === 'windows' && kind === 'potplayer') return 'PotPlayer';
  if (os === 'android' && kind === 'mxplayer') return 'MX Player';
  if (os === 'android' && kind === 'chooser') return 'Android Video Oynatici';
  if (os === 'android') return 'VLC for Android';
  if (os === 'ios') return 'VLC Mobile';
  return 'VLC Media Player';
}

function triggerAnchorProtocolUri(uri: string): void {
  if (typeof document === 'undefined' || !uri) return;
  const link = document.createElement('a');
  link.href = uri;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function hasActiveUserGesture(): boolean {
  if (typeof navigator === 'undefined') return false;
  const navWithAct = navigator as Navigator & {
    userActivation?: { isActive?: boolean };
  };
  if (navWithAct.userActivation && typeof navWithAct.userActivation.isActive === 'boolean') {
    return navWithAct.userActivation.isActive;
  }
  return true;
}

function isChromeExternalLauncherBridgeReady(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.documentElement?.dataset?.izleExternalLauncher);
}

function tryLaunchViaChromeExtensionBridge(uri: string, timeoutMs = 850): Promise<boolean> {
  if (typeof window === 'undefined' || !isChromeExternalLauncherBridgeReady()) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const reqId = `ext-vlc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const handleMsg = (event: MessageEvent) => {
      if (settled || event.source !== window) return;
      const data = event.data as {
        type?: string;
        reqId?: string;
        ok?: boolean;
      } | null;
      if (!data || data.type !== 'IZLE_EXT_LAUNCH_EXTERNAL_URI_RES' || data.reqId !== reqId) {
        return;
      }
      settled = true;
      window.removeEventListener('message', handleMsg);
      resolve(Boolean(data.ok));
    };

    window.addEventListener('message', handleMsg);
    window.postMessage(
      {
        type: 'IZLE_EXT_LAUNCH_EXTERNAL_URI_REQ',
        reqId,
        uri,
      },
      '*',
    );

    window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', handleMsg);
      resolve(false);
    }, timeoutMs);
  });
}

function buildAndroidIntentUri(
  rawStreamUrl: string,
  title: string,
  player: ExternalPlayerKind,
): string {
  const noHash = rawStreamUrl.split('#')[0].trim();
  const scheme = /^https:\/\//i.test(noHash) ? 'https' : 'http';
  const hostPathQuery = noHash.replace(/^https?:\/\//i, '');
  const safeTitle = (title || 'Canli Yayin').replace(/[;#\r\n]+/g, ' ').trim();
  const encodedTitle = encodeURIComponent(safeTitle);

  if (player === 'mxplayer') {
    const fb = encodeURIComponent(
      'https://play.google.com/store/apps/details?id=com.mxtech.videoplayer.ad',
    );
    return `intent://${hostPathQuery}#Intent;scheme=${scheme};package=com.mxtech.videoplayer.ad;type=video/*;S.title=${encodedTitle};S.browser_fallback_url=${fb};end`;
  }

  if (player === 'chooser') {
    return `intent://${hostPathQuery}#Intent;scheme=${scheme};type=video/*;S.title=${encodedTitle};end`;
  }

  const vlcFb = encodeURIComponent(
    'https://play.google.com/store/apps/details?id=org.videolan.vlc',
  );
  return `intent://${hostPathQuery}#Intent;scheme=${scheme};package=org.videolan.vlc;type=video/*;S.title=${encodedTitle};S.browser_fallback_url=${vlcFb};end`;
}

export async function launchStreamInExternalPlayer(params: {
  rawStreamUrl: string;
  title: string;
  referer?: string;
  player?: ExternalPlayerKind;
  isAutoTriggered?: boolean;
}): Promise<{
  ok: boolean;
  needsMobileTapConfirm: boolean;
  showWindowsSetupHint: boolean;
  playerLabel: string;
}> {
  const streamUrl = (params.rawStreamUrl || '').trim();
  const os = detectClientOsPlatform();
  const chosen = params.player ?? getPreferredExternalPlayer();
  const playerLabel = getExternalPlayerDisplayName(chosen, os);

  if (!streamUrl || !/^https?:\/\//i.test(streamUrl) || os === 'tv') {
    return {
      ok: false,
      needsMobileTapConfirm: false,
      showWindowsSetupHint: false,
      playerLabel,
    };
  }

  // 1. Android (Samsung Galaxy S23 Ultra vb.) -> Sifir indirmeli dogrudan VLC / MX Player Intent!
  if (os === 'android') {
    const intentUri = buildAndroidIntentUri(streamUrl, params.title, chosen);
    const gestureActive = !params.isAutoTriggered || hasActiveUserGesture();
    if (gestureActive) {
      triggerAnchorProtocolUri(intentUri);
      return {
        ok: true,
        needsMobileTapConfirm: false,
        showWindowsSetupHint: false,
        playerLabel,
      };
    }
    return {
      ok: true,
      needsMobileTapConfirm: true,
      showWindowsSetupHint: false,
      playerLabel,
    };
  }

  // 2. iOS (iPhone / iPad) -> VLC Mobile x-callback-url
  if (os === 'ios') {
    const iosUri = `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(streamUrl)}`;
    const gestureActive = !params.isAutoTriggered || hasActiveUserGesture();
    if (gestureActive) {
      triggerAnchorProtocolUri(iosUri);
      return {
        ok: true,
        needsMobileTapConfirm: false,
        showWindowsSetupHint: false,
        playerLabel,
      };
    }
    return {
      ok: true,
      needsMobileTapConfirm: true,
      showWindowsSetupHint: false,
      playerLabel,
    };
  }

  // 3. Windows 11 PC -> izlevlc:// (Tek pencere --one-instance + Baslik + Referer) veya potplayer://
  if (os === 'windows') {
    let desktopUri = '';
    if (chosen === 'potplayer') {
      desktopUri = `potplayer://${streamUrl}`;
    } else {
      const uB64 = toBase64UrlUtf8(streamUrl);
      const tB64 = toBase64UrlUtf8((params.title || 'Izle Panel').trim());
      const rB64 = params.referer ? toBase64UrlUtf8(params.referer.trim()) : '';
      desktopUri = `izlevlc://play/?u=${uB64}&t=${tB64}${rB64 ? `&r=${rB64}` : ''}`;
    }

    // Eklenti v9 kuruluysa 5 saniyelik kullanici etkilesimi suresi gecmis olsa bile %100 otomatik baslatir!
    const launchedByExt = await tryLaunchViaChromeExtensionBridge(desktopUri);
    if (!launchedByExt) {
      triggerAnchorProtocolUri(desktopUri);
    }

    return {
      ok: true,
      needsMobileTapConfirm: false,
      showWindowsSetupHint: chosen === 'vlc' && !isWindowsVlcBridgeMarkedInstalled(),
      playerLabel,
    };
  }

  // 4. macOS / Linux -> vlc://
  const unixUri = `vlc://${streamUrl}`;
  const launchedByExtUnix = await tryLaunchViaChromeExtensionBridge(unixUri);
  if (!launchedByExtUnix) {
    triggerAnchorProtocolUri(unixUri);
  }
  return {
    ok: true,
    needsMobileTapConfirm: false,
    showWindowsSetupHint: false,
    playerLabel,
  };
}

export function downloadWindowsVlcBridgeInstallerBat(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const binary = atob(WINDOWS_VLC_INSTALLER_BAT_B64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/x-bat' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = 'izle-vlc-otomatik-baslatici-kur.bat';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
  setWindowsVlcBridgeMarkedInstalled(true);
}
