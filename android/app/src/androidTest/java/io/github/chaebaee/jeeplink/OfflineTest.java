package io.github.chaebaee.jeeplink;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;

import android.os.SystemClock;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class OfflineTest {
    private String evaluate(ActivityScenario<MainActivity> app, String script) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        app.onActivity(activity -> {
            WebView planner = activity.getWindow().getDecorView().findViewWithTag("planner");
            String checked = "try { " + script + " } catch (error) { String(error) + ' ' + error.stack }";
            planner.evaluateJavascript(checked, value ->
                    result.offer(value == null ? "No JavaScript result" : value));
        });
        String value = result.poll(30, TimeUnit.SECONDS);
        if (value == null) fail("Timed out waiting for WebView to evaluate " + script);
        return value;
    }

    @Test
    public void planWithoutNetwork() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            long deadline = SystemClock.elapsedRealtime() + 30000;
            while (!"true".equals(evaluate(app, "!!document.querySelector('#cards .trip')"))) {
                if (SystemClock.elapsedRealtime() >= deadline) fail("Planner did not load");
                SystemClock.sleep(250);
            }
            assertEquals("true", evaluate(app, """
                (() => {
                    const form = document.querySelector('#search');
                    form.elements.origin.value = 'c-gtpavia';
                    form.elements.destination.value = 'c-sm';
                    form.elements.passenger.value = 'student';
                    if (form.elements.date) return false;
                    form.requestSubmit();
                    return document.querySelector('.trip .total').textContent.includes('17.25');
                })()
                """));
            assertEquals("true", evaluate(app, """
                (() => {
                    document.querySelector('[data-vehicle=traditional]').click();
                    return document.querySelector('.trip .total').textContent.includes('14.50')
                        && document.querySelector('#map path') !== null
                        && document.querySelector('#reconnect').hidden;
                })()
                """));
            assertEquals("true", evaluate(app, """
                (() => {
                    const theme = document.querySelector('#theme');
                    const before = document.documentElement.dataset.bsTheme;
                    theme.click();
                    const after = document.documentElement.dataset.bsTheme;
                    return before !== after && after === localStorage.getItem('jeeplink-theme');
                })()
                """));
            assertEquals("true", evaluate(app, """
                (() => {
                    const form = document.querySelector('#search');
                    form.elements.origin.value = 'c-ui';
                    form.elements.destination.value = 'c-molo';
                    form.elements.passenger.value = 'regular';
                    document.querySelector('[data-vehicle=modern]').click();
                    const option = document.querySelector('.walk-card');
                    option.querySelector('summary').click();
                    return option.textContent.includes('Iloilo Central Market')
                        && option.textContent.includes('2.50');
                })()
                """));
            long mapDeadline = SystemClock.elapsedRealtime() + 10000;
            while (!"true".equals(evaluate(app, "!!document.querySelector('#map .walk-path')"))) {
                if (SystemClock.elapsedRealtime() >= mapDeadline) fail("No walk drawn after expanding");
                SystemClock.sleep(200);
            }
            assertEquals("true", evaluate(app, """
                (() => {
                    const form = document.querySelector('#search');
                    form.elements.origin.value = 'c-leganes';
                    form.elements.destination.value = 'c-sm';
                    form.requestSubmit();
                    const hasRide = document.querySelector('.trip .line').textContent === "LD";
                    document.querySelector('#open-pins').click();
                    if (!document.querySelector('#to-pin')) return false;
                    document.querySelector('#confirm-pin').click();
                    form.requestSubmit();
                    return hasRide && form.elements.destination.value === "c-sm"
                        && !!document.querySelector('.foot-step')
                        && !!document.querySelector('#map canvas.atlas-art');
                })()
                """));
        }
    }
}
