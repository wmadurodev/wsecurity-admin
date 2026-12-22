package dev.wmaduro.wsecurity.admin.session;

import static org.assertj.core.api.Assertions.assertThat;

import dev.wmaduro.wsecurity.admin.testsupport.AbstractLoginIT;
import dev.wmaduro.wsecurity.admin.testsupport.Browser;
import dev.wmaduro.wsecurity.admin.testsupport.TestIdp;
import java.net.URLEncoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

/** Back-channel logout vindo do IdP (fase 0027, RF-BCL-06): encerra as sessões do usuário no console. */
class BackChannelLogoutIT extends AbstractLoginIT {

    private static final String ENDPOINT = "/logout/connect/back-channel/wsecurity";

    @Test
    void validNoticeEndsEverySessionOfTheUser() {
        Browser first = loggedIn();
        Browser second = loggedIn();

        HttpResponse<String> response =
                notice(TestIdp.logoutToken(idp.baseUrl(), TestIdp.CLIENT_ID, TestIdp.SUBJECT, true));

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(first.get("/bff/session").statusCode()).isEqualTo(401);
        assertThat(second.get("/bff/session").statusCode()).isEqualTo(401);
    }

    @Test
    void invalidNoticesAreRefusedAndKeepTheSession() {
        Browser browser = loggedIn();

        assertThat(notice(TestIdp.logoutToken(idp.baseUrl(), TestIdp.CLIENT_ID, TestIdp.SUBJECT, false))
                        .statusCode())
                .isEqualTo(400);
        assertThat(notice(TestIdp.logoutToken(idp.baseUrl(), "outro-cliente", TestIdp.SUBJECT, true))
                        .statusCode())
                .isEqualTo(400);
        assertThat(notice(TestIdp.logoutToken("http://outro-emissor", TestIdp.CLIENT_ID, TestIdp.SUBJECT, true))
                        .statusCode())
                .isEqualTo(400);

        assertThat(browser.get("/bff/session").statusCode()).isEqualTo(200);
    }

    @Test
    void noticeForAnotherUserKeepsTheSession() {
        Browser browser = loggedIn();

        notice(TestIdp.logoutToken(idp.baseUrl(), TestIdp.CLIENT_ID, "c0ffee00-0000-4000-8000-0000000000ff", true));

        assertThat(browser.get("/bff/session").statusCode()).isEqualTo(200);
    }

    private Browser loggedIn() {
        Browser browser = browser();
        login(browser, "/", Login.asAdmin());
        assertThat(browser.get("/bff/session").statusCode()).isEqualTo(200);
        return browser;
    }

    /** O IdP chama sem cookie nem CSRF (servidor para servidor). */
    private HttpResponse<String> notice(String logoutToken) {
        return browser().postForm(ENDPOINT, "logout_token=" + URLEncoder.encode(logoutToken, StandardCharsets.UTF_8));
    }
}
