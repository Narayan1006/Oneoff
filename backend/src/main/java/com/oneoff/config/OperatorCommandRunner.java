package com.oneoff.config;

import com.oneoff.service.OperatorService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Optional one-shot operator CLI runner triggered only when {@code oneoff.operator.action}
 * (or {@code ONEOFF_OP_ACTION}) is non-blank. Intended to be invoked with
 * {@code --spring.main.web-application-type=none --spring.task.scheduling.enabled=false}.
 */
@Component
public class OperatorCommandRunner implements ApplicationRunner {

    private final OperatorService operatorService;
    private final ConfigurableApplicationContext context;
    private final Environment environment;
    private final String action;
    private final String email;
    private final String password;

    public OperatorCommandRunner(
        OperatorService operatorService,
        ConfigurableApplicationContext context,
        Environment environment,
        @Value("${oneoff.operator.action:${ONEOFF_OP_ACTION:}}") String action,
        @Value("${oneoff.operator.email:${ONEOFF_OP_EMAIL:}}") String email,
        @Value("${oneoff.operator.password:${ONEOFF_OP_PASSWORD:}}") String password
    ) {
        this.operatorService = operatorService;
        this.context = context;
        this.environment = environment;
        this.action = action;
        this.email = email;
        this.password = password;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (action == null || action.isBlank()) {
            return;
        }
        switch (action.trim().toLowerCase()) {
            case "promote" -> operatorService.promoteToAdmin(email);
            case "demote" -> operatorService.demoteToMember(email);
            case "rotate-password" -> operatorService.rotatePassword(email, password);
            default -> throw new IllegalArgumentException("Unsupported operator action: " + action);
        }
        if ("none".equalsIgnoreCase(environment.getProperty("spring.main.web-application-type", ""))) {
            int code = SpringApplication.exit(context, () -> 0);
            System.exit(code);
        }
    }
}
